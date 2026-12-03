---
slug: board-lane-visibility
status: verifying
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
| D3 | Hide a project's section in the Threads list when all of its threads are filtered out (matching how empty projects already behave), including its ordinary (non-Needs-you) Project Lead row. | Prevents empty project headers from cluttering the Threads list when all a project's items are in Backlog or Someday; the project lead remains reachable via the Projects page or assistant popup and reappears automatically if it needs you (D9). | defaulted |
| D4 | In the thread page's sidebar, always keep the currently open thread visible even if its priority group is unchecked. | Opening a Backlog/Someday thread from the Projects board should still show it selected in the sidebar. | defaulted |
| D5 | On the Projects board, the checkbox control is excluded from phone hold-to-place gestures and background poll redraws do not clobber in-flight toggles. | Prevents accidental lane placement on phone and keeps toggling responsive during 5s polling. | defaulted |
| D6 | Always show threads that have "Needs you" in the Threads list, even when their priority group is unchecked. | Threads waiting on a decision or permission prompt should not disappear from view. | user |
| D7 | Searching in the Threads list includes threads from unchecked priority groups. | Hiding Backlog/Someday cuts day-to-day clutter while search remains an intentional lookup across open threads. | user |
| D8 | Use the v2 mockups (`docs/plans/board-lane-visibility/artifacts/board-desktop-v2.html` and `board-phone-v2.html`) with the inline "Show in list" checkbox in each priority lane header. | Fits cleanly inline on both desktop and phone headers as requested by Collin. | user |
| D9 | Supersedes D3 when a Project Lead needs you: keep a project's section and Project Lead row visible when `leadsOn` is true and that project's Project Lead record has "Needs you", even if all ordinary threads in that project are filtered out (honoring saved project collapse state, which shows the existing amber Needs-you dot on the collapsed header). | Project leads can post `question` and `needs` cards (`protocol/app/project-lead.md:47`); keeping them visible preserves D6. | review-round-1 |

## Spec

### Flow

```mermaid
flowchart TD
  A["Toggle 'Show in list' on a priority lane"] --> B["Save lane visibility for this project on the hub"]
  B --> C["Threads list fetches threads with each thread's lane and visibility"]
  C --> D{"In Archived view or searching?"}
  D -- yes --> E["Show matching threads regardless of lane visibility"]
  D -- no --> F{"Lane checked, Needs you, or currently open in sidebar?"}
  F -- yes --> G["Show thread (or package)"]
  F -- no --> H["Hide thread"]
  G --> I{"Project has visible threads or a Needs-you Project Lead?"}
  H --> I
  I -- yes --> J["Show project section"]
  I -- no --> K["Omit empty project section"]
```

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
   - Caches per unique `(machine, project)` pair within the call:
     - For multi-repo keys (`multi.isMultiRepoKey(project)`), check `await settings.getMultiRepoProject(hub, multi.multiRepoId(project))`. If the multi-repo project no longer exists (deleted), mark that `(machine, project)` as having no accessible board so its retained threads always receive `show_in_threads: true` (never trapped hidden without a board to toggle).
     - Otherwise compute `key = await projectLead.identity(hub, registry, machine, project)`.
   - Returns a `Map` from `thread.id` to `{ board_lane, show_in_threads }`:
     - Skip `special(t)` (assistant / project lead) — they do not belong to priority lanes.
     - For all other threads: look up `board = key ? boardOf(data, key) : null`.
     - `board_lane`: `board && LANES.includes(board.items[t.id]?.lane) ? board.items[t.id].lane : defaultLane(t)` (unopened stubs without a stored lane default to `'backlog'`; other threads default to `'active'`).
     - If the thread belongs to a deleted multi-repo project (no accessible board), set `show_in_threads: true`.
     - Otherwise `visibleLanes = visibleLanesOf(board)` (defaults to `DEFAULT_VISIBLE_LANES` when `board` is null or has no `visible_lanes`) and `show_in_threads = visibleLanes.includes(board_lane)`.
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
     - Inside each priority `.board-lane`, place a `<label class="board-lane-vis">` containing `<input type="checkbox" data-vis-lane="<id>">` and visible text `"Show in list"`, aligned on the same header row as the lane name and count (right side of the header row).
     - Set `input.setAttribute('aria-label', \`Show ${name} in threads list\`)` so accessibility and tests can target each lane unambiguously.
     - Checked state comes from `pendingVisibility.has(id) ? pendingVisibility.get(id).visible : (Array.isArray(data.visible_lanes) ? data.visible_lanes.includes(id) : (id === 'active' || id === 'up_next'))`.
2. **Interaction, response reconciliation & focus preservation:**
   - Track in-flight lane toggles in `pendingVisibility = new Map()` (keyed by lane id, value `{ visible, ticket }`) and `refocusVisLane = null`, cleared on `mount` and `unmount` when switching projects.
   - All checkbox-driven redraws (start, success, and error) call `redraw(true)` (gesture-aware, draft-preserving background redraw) so unsaved New group or Rename drafts are not erased and live Quick manage gestures are not interrupted.
   - On checkbox `change`:
     - If `pendingVisibility.has(id)`, ignore duplicate changes until the request settles.
     - If `document.activeElement === input`, record `refocusVisLane = id` so focus can be restored once the save settles.
     - Increment `seq++` (invalidating any in-flight `refresh()` `GET /boards` so an older poll response cannot overwrite the new state).
     - Store `{ visible: input.checked, ticket: ++visTicket }` in `pendingVisibility`, disable that checkbox (`input.disabled = true`) and add `.saving` class to the label while in flight, and call `redraw(true)`.
     - Send `PUT /boards/lanes/${encodeURIComponent(id)}` with `{ ...currentIdentity, visible }`.
     - On success (if still mounted on the same project identity and matching `pendingVisibility.get(id) === entry`):
       - Increment `seq++` again to invalidate any `GET /boards` that started before this save settled (e.g., while another concurrent save was still pending).
       - Update only `id`'s membership in `data.visible_lanes` (using canonical `lanes` order) rather than replacing the full array from a response that may have raced with a concurrent toggle on another lane.
       - Remove `id` from `pendingVisibility`, clear `error`, call `redraw(true)`.
       - If `refocusVisLane === id`, clear `refocusVisLane` and, only when focus was lost to the document (`document.activeElement === document.body || !document.activeElement`, never stealing focus from controls inside or outside `root` such as the project picker), focus `root.querySelector(\`input[data-vis-lane="${id}"]\`)` if present and not disabled.
       - Call `refresh()` only when `pendingVisibility.size === 0` (so concurrent toggles finish cleanly before re-syncing).
     - On error (if still mounted on the same project identity and matching entry): remove `id` from `pendingVisibility` (reverts checkbox to `data.visible_lanes`), set `error = e.message`, call `redraw(true)`, and apply the same `refocusVisLane` restoration if `refocusVisLane === id`.
   - Clear `refocusVisLane` whenever another control inside `root` receives focus (`focusin` on a non-matching element).
   - In `section` `pointerdown` handler, exclude `.board-lane-vis` alongside `.board-chevron` (`!e.target.closest('.board-chevron, .board-lane-vis')`) so tapping the checkbox never triggers a phone gesture.
   - Keep `.board-lane-vis` outside `.board-chevron` so clicking the checkbox or its label never toggles lane collapse on phone.
   - In `render()`, before `root.replaceChildren(...)`:
     - Capture `focusedVisLane = root.contains(document.activeElement) ? (document.activeElement.dataset?.visLane || null) : null`.
     - Only call `focused.setSelectionRange(...)` for text-selectable inputs (`focused.type !== 'checkbox'` and `typeof focused.selectionStart === 'number'`).
     - After `root.replaceChildren(...)`, if `focusedVisLane` is set, find `root.querySelector(\`input[data-vis-lane="${focusedVisLane}"]\`)` and focus it if present and not disabled.
3. **Styling (`viewer/pages/views.css`):**
   - Style `.board-lane-head` / `.board-lane` and `.board-lane-vis` to match `board-desktop-v2.html` (1280×760) and `board-phone-v2.html` (390×844):
     - Inline header row with lane title + count on the left and `.board-lane-vis` on the right (`white-space: nowrap`, clean alignment, comfortable tap height on phone).
     - Allow `.board-lane-head` to wrap (`flex-wrap: wrap; row-gap: 4px;`) so at narrow intermediate desktop widths (e.g., 601px–900px) `.board-lane-vis` wraps cleanly onto a second line inside the header without overflowing the lane, while remaining single-row at 1280px and 390px.
     - Checkbox uses `accent-color: var(--accent)` / `var(--accent-text)` matching the app theme; `.board-lane-vis.saving` uses reduced opacity (`0.55`).
     - Does not alter Topic view layout or Quick manage layout.

### 4. Threads List & Sidebar UI (`viewer/pages/threads.js`)

1. **Visibility predicate (`isVisibleByBoard(t)`):**
   - Applies only when `!showArchived` and `!hasSearch` (Decision D7: search includes threads from unchecked priority groups; IDEA.md: Archived view is unaffected).
   - Always returns `true` if:
     - `t.show_in_threads !== false` (so checked lanes, and any stale cached rows lacking the field before the first poll completes, remain visible), OR
     - `needsYouOf(t)` is truthy (Decision D6: threads with "Needs you" always show), OR
     - `t.id === currentId` (Decision D4: currently open thread stays in `shown` in the thread sidebar; saved project/package collapse state continues to be honored as today), OR
     - `t.package` is present and any non-archived member `m` of `t.package.items` (looked up in `threads`) satisfies `needsYouOf(m)` or `m.id === currentId` (Decision D2 + D4 + D6).
   - Otherwise returns `false` (hides the thread from `shown`).
2. **Project sections & Project Lead rows (Decision D3 + D9):**
   - Build `groups` from `shown` as today.
   - In addition, when `leadsOn && !showArchived && !hasSearch`, scan `leads` (`t.project_lead` records): if a project's lead record `record` is not yet in `groups`, has `needsYouOf(record)`, and is eligible (`record.machine_key && (!isMulti(record) || savedGroup(record))`), add `key -> []` to `groups` (using `record` as `first` for project name/label derivation and sorting its group metric by `userStamp(record)` / `createdStamp(record)` when `members.length === 0`). A lead-only section honors saved project collapse state like any other project: when collapsed, its header displays the existing amber "Needs you" dot (`viewer/pages/threads.js:326-327`), and expanding reveals the Project Lead row.
   - Otherwise, a project with 0 surviving threads and no Needs-you Project Lead is omitted from `groups` (no empty project section; hiding its ordinary non-Needs-you Project Lead row alongside the empty section is intended under D3 — the lead remains reachable via the Projects page or assistant popup).
3. **Empty state message:**
   - Track whether any non-archived ordinary top-level threads exist before board-visibility filtering (`hasAnyOpenThreads`).
   - Compute `emptyEl.hidden` after `groups` is populated (including any Needs-you Project Lead groups): when `!hasSearch`, set `emptyEl.hidden = groups.size > 0 || !!showAssistant` (so a lead-only section never renders alongside "No threads yet.").
   - When `!hasSearch && !showArchived && groups.size === 0 && !showAssistant`:
     - If `hasAnyOpenThreads`, show `"No threads in shown priority groups."` instead of `"No threads yet."`.
     - Otherwise keep `"No threads yet."`.

### 5. User Guide (`docs/guide/`)

1. Update `docs/guide/projects-and-tools.md` under "How do I search and manage the Projects Board?" to document the "Show in list" checkbox on each priority group (Active and Up next checked by default; Backlog and Someday unchecked by default) and refresh all `Source:` line references affected by edits in `boards.js`, `project-board.js`, and `views.css`.
2. Update `docs/guide/threads.md` under "How do I collapse projects, search, or sort the thread list?" to explain that the Threads list shows priority groups checked on each project's board (Active and Up next by default), while Needs you threads (including Project Leads), search results, and Archived view still show matching threads from unchecked priority groups, and refresh all affected `Source:` line references (`threads.js`, `boards.js`, `routes.js`).
3. Update `docs/guide/stubs.md` and `docs/guide/assistant-and-project-lead.md` to note that unopened stubs saved in Backlog by default are hidden from the Threads list until opened or until Backlog is checked on the Projects board (and can be found and opened from the Projects board), and in `docs/guide/assistant-and-project-lead.md` also note that a project's pinned Project Lead row is hidden from the Threads list when all of its threads are filtered out by unchecked priority groups (unless the lead needs you), while remaining reachable from the Projects page or assistant popup.
4. Update `docs/guide/README.md` index entry wording under Threads / Projects and tools so priority-group visibility in the Threads list is discoverable from the index.

### Non-Goals

- No visibility checkboxes on custom Topic groups.
- No change to default lane placement for new threads (`active`) or unopened stubs (`backlog`).
- No hiding of archived threads in Archived view.
- No moving, archiving, or deleting of threads when a lane is unchecked.

### Edge Cases

- **Existing projects without `visible_lanes` in `boards.json`:** default to `['active', 'up_next']` on both `GET /boards` and `GET /threads`.
- **All four lanes unchecked (`visible_lanes: []`):** saved and respected; only Needs you threads (and Needs-you Project Leads), currently open sidebar thread, search results, or Archived view show threads for that project; empty Threads list displays `"No threads in shown priority groups."`.
- **Multi-repo projects:** `boards.js` resolves `multi:<id>` via `projectLead.identity` so `GET /boards`, `PUT /boards/lanes/:lane`, and `threadListVisibility` share the same key; if a multi-repo project is deleted, its retained threads default to `show_in_threads: true` so they are never hidden without a board to toggle.
- **Unopened stubs:** stubs without an explicit stored lane default to `backlog`, so by default they are hidden from the Threads list until opened or until Backlog is checked; stubs already placed in `active` or `up_next` (such as lead-created or package stubs explicitly placed there) keep their stored lane and visibility.
- **Concurrent toggles & background polls:** `PUT /boards/lanes/:lane` invalidates in-flight `refresh()` `GET`s via `seq++`, updates only its own lane on success, preserves checkbox focus by `data-vis-lane`, and skips `setSelectionRange` on checkboxes.

### Validation Commands

Add test coverage for the new feature in the existing suites and run:

1. **Hub unit & API tests:**
   `node --test viewer/test/project-board.test.js viewer/test/app-thread-list.test.js machine/test/name-guard.test.js`
   - `viewer/test/project-board.test.js`: default `visible_lanes` (`['active', 'up_next']`), `PUT /boards/lanes/:lane` persistence (including explicit empty array `[]`), invalid lane / non-boolean `visible` 400 validation, project isolation, multi-repo key support.
   - `viewer/test/app-thread-list.test.js`: `board_lane` and `show_in_threads` on `GET /threads?view=list` (defaults for ordinary threads and unopened stubs, custom `visible_lanes`, deleted multi-repo project fallback to `show_in_threads: true`).
2. **Browser tests (Chromium + Firefox via viewer Playwright config):**
   `npm --prefix viewer run test:browser -- app-project-board.spec.js app-threads.spec.js browser.spec.js`
   - `viewer/test/app-project-board.spec.js`: inline "Show in list" checkboxes in Priority view (not in Topic view, hidden in Quick manage), default checked state, toggling persists across reload, toggling preserves open New group / Rename drafts, keyboard focus restores after save settles, phone tap does not collapse lane, narrow-width (~601px–700px) header containment without horizontal overflow, delayed `GET` arriving during/after concurrent `PUT` saves does not clobber toggled checkbox.
   - `viewer/test/app-threads.spec.js`: hides Backlog/Someday by default, shows them when checked on board, keeps Needs you threads (and Needs-you Project Lead with empty-state hidden) visible when lane unchecked, search finds unchecked-lane threads, Archived view unaffected, sidebar keeps currently open thread visible, empty-state message when all open threads are hidden. Update existing tests in `app-threads.spec.js` that expect unopened default-lane (`backlog`) stubs on the default list (such as the sort/badge test) to enable Backlog explicitly so they keep testing their target behaviors.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Project Lead can post `question`/`needs` cards, so building `groups` only from `shown` hides a waiting Project Lead when all ordinary threads are filtered out. | upheld | Updated Spec §4.2 and added D9 to keep a project group and Project Lead row whenever `leadsOn` is true and the lead needs you. |
| intent | minor | Spec §5.2 did not require refreshing displaced `Source:` line references in `docs/guide/threads.md` and `projects-and-tools.md`. | upheld | Updated Spec §5.1–5.2 to require refreshing all affected `Source:` references in both guide files. |
| mechanics | blocking | Browser validation command used `npx --prefix viewer playwright test` instead of `npm --prefix viewer run test:browser -- ...`, missing viewer Playwright config. | upheld | Updated Spec Validation Commands to `npm --prefix viewer run test:browser -- app-project-board.spec.js app-threads.spec.js`. |
| mechanics | major | Project Lead waiting on Collin can be hidden when all ordinary threads in that project are filtered out. | upheld | Same fix as intent #1 (Spec §4.2 + D9). |
| mechanics | major | Deleted multi-repo project retains threads in Threads list with no accessible board; old `boards.json` settings would trap unchecked threads hidden. | upheld | Updated Spec §1.5 and Edge Cases: deleted multi-repo projects (`getMultiRepoProject` returns null) always emit `show_in_threads: true`. |
| mechanics | major | Keeping `currentId` in `shown` does not override collapsed project/package state; Spec should state whether collapse state is honored. | downgraded (minor) | Checked `viewer/pages/threads.js:166,337`: existing sidebar already honors saved collapse state for `currentId`. Clarified in Spec §4.1 that saved collapse state continues to be honored. |
| mechanics | minor | Stale `GET /boards` or out-of-order concurrent `PUT`s could overwrite displayed checkbox state. | upheld | Updated Spec §3.2: increment `seq` on `PUT` start, update only that lane's membership on success, and call `refresh()` only when `pendingVisibility.size === 0`. |
| mechanics | minor | Skipping `setSelectionRange` avoids error but does not preserve checkbox focus across DOM redraws. | upheld | Updated Spec §3.2 to restore checkbox focus by `data-vis-lane` after `replaceChildren`. |
| mechanics | minor | Stub edge case should note that stubs with an explicit stored lane (e.g. `up_next`) keep their lane. | upheld | Qualified stub edge case in Spec Edge Cases. |
| mechanics | minor | Validation section should specify concrete feature assertions for each test suite. | upheld | Added concrete required test cases per suite in Spec Validation Commands. |
| mechanics | minor | Validation list omitted `node --test machine/test/name-guard.test.js` selected by `pick-tests.js`. | upheld | Added `machine/test/name-guard.test.js` to Spec Validation Commands. |
| mechanics | minor | Guide index (`docs/guide/README.md`) should be updated to make the new feature discoverable, plus `Source:` line refreshes. | upheld | Updated Spec §5.3 to require updating `docs/guide/README.md` index entries alongside the guide pages. |

### Round 2 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Spec §1.5 + Edge Cases: deleted multi-repo projects fall back to `show_in_threads: true`; qualified unopened stub fallback for stubs without an explicit stored lane.
- Spec §3.2: `seq++` on `PUT /boards/lanes/:lane` start, per-lane `visible_lanes` merge on success, `refresh()` only when `pendingVisibility.size === 0`, focus restoration by `data-vis-lane`.
- Spec §4.1–4.2 + D9: keep project section and Project Lead row when `leadsOn` and Project Lead needs you; clarified `currentId` honors saved collapse state.
- Spec §5: require updating `docs/guide/README.md` index entries and refreshing all displaced `Source:` references in `projects-and-tools.md` and `threads.md`.
- Spec Validation Commands: switched browser command to `npm --prefix viewer run test:browser -- app-project-board.spec.js app-threads.spec.js`, added `machine/test/name-guard.test.js`, and enumerated concrete feature test assertions.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Under D3, hiding an empty filtered project section also hides its ordinary (non-Needs-you) Project Lead row; Spec should say whether this loss is intended. | upheld | Confirmed under D3 and stated explicitly in D3 and Spec §4.2 that hiding the ordinary Project Lead row with an empty filtered section is intended (still reachable via Projects page / assistant popup, and reappears when Needs you under D9). |
| intent | minor | `docs/guide/stubs.md` and `docs/guide/assistant-and-project-lead.md` describe finding unopened Backlog stubs as before; update them to mention the Projects board / Backlog checkbox. | upheld | Added Spec §5.3 requiring updates to `docs/guide/stubs.md` and `docs/guide/assistant-and-project-lead.md`. |
| mechanics | major | Ordinary redraw on checkbox toggle recreates New group and Rename forms and can erase unsaved drafts. | upheld | Updated Spec §3.2 to require `render(true)` (draft-preserving redraw) on checkbox start, success, and error, plus test coverage in `app-project-board.spec.js`. |
| mechanics | minor | A `GET` started during two concurrent pending saves can arrive after the first `PUT` succeeds and overwrite the first confirmed toggle. | upheld | Updated Spec §3.2 to also increment `seq++` on `PUT` success, invalidating older `GET`s, plus browser test coverage. |
| mechanics | minor | Keyboard activation loses focus when the in-flight redraw disables the checkbox. | upheld | Updated Spec §3.2 to track `refocusVisLane` across save and restore focus on settle if focus has not moved elsewhere in `root`. |
| mechanics | minor | Spec §4.2 / D9 should state whether a lead-only Needs-you section honors saved collapse state. | upheld | Clarified in D9 and Spec §4.2 that a lead-only section honors saved collapse state and shows the existing amber Needs-you dot on its collapsed header. |
| mechanics | minor | `emptyEl.hidden` checked `shown.length > 0` before lead-only groups are added, which could show "No threads yet." alongside a Needs-you Project Lead. | upheld | Updated Spec §4.3 to set `emptyEl.hidden` from `groups.size > 0 || !!showAssistant` after lead-only groups are added, and assert it in `app-threads.spec.js`. |
| mechanics | minor | Between 601px and desktop width, four narrow lanes can crowd/overflow the nowrap checkbox header. | upheld | Updated Spec §3.3 to allow `.board-lane-head` wrapping (`flex-wrap: wrap; row-gap: 4px;`) plus a narrow-width containment check in `app-project-board.spec.js`. |
| mechanics | minor | Spec §5.2 only mentioned refreshing `threads.js` `Source:` citations in `docs/guide/threads.md`, omitting `boards.js` and `routes.js`. | upheld | Broadened Spec §5.2 to refresh all affected `Source:` citations (`threads.js`, `boards.js`, `routes.js`). |
| mechanics | minor | Validation browser command omitted `browser.spec.js` selected by `pick-tests.js` for committed HTML mockups. | upheld | Added `browser.spec.js` to Spec Validation Commands. |

### Round 3 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- D3, D9, Spec §4.2–4.3: clarified ordinary Project Lead row hides with empty filtered section (intended), lead-only Needs-you section honors saved collapse state (showing amber dot on collapsed header), and `emptyEl.hidden` is computed from `groups.size > 0 || !!showAssistant` after lead-only groups are added.
- Spec §3.2–3.3: checkbox toggle start/success/error use `render(true)` (preserving New group / Rename drafts), `PUT` success also bumps `seq++` (invalidating older `GET`s), `refocusVisLane` restores keyboard focus after save settles, and `.board-lane-head` wraps cleanly (`flex-wrap: wrap; row-gap: 4px;`) at narrow intermediate desktop widths.
- Spec §5: added `docs/guide/stubs.md` and `docs/guide/assistant-and-project-lead.md` updates, and broadened `docs/guide/threads.md` `Source:` refreshes to `threads.js`, `boards.js`, and `routes.js`.
- Spec Validation Commands: added `browser.spec.js` and concrete browser assertions for draft preservation, keyboard refocus, narrow-width containment, concurrent-save/GET ordering, and lead-only empty-state hiding.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | A collapsed package header does not show a Needs-you indicator when a member is waiting on Collin. | declined | Checked `viewer/pages/threads.js:154-175`: collapsed package headers already render only title, Package badge, and completion count regardless of lane visibility. Keeping the package in `shown` when a member needs you preserves existing collapse behavior; redesigning collapsed package headers is out of scope. |
| mechanics | minor | Direct `render(true)` on visibility save completion could interrupt a live Quick manage gesture. | upheld | Updated Spec §3.2 to use `redraw(true)` (existing gesture-aware, draft-preserving redraw). |
| mechanics | minor | `!root.contains(document.activeElement)` on refocus could steal focus from controls outside the board (e.g. project picker). | upheld | Updated Spec §3.2 to restore focus only when `document.activeElement === document.body || !document.activeElement`. |
| mechanics | minor | Existing `app-threads.spec.js` sort/badge test expects two default-lane unopened stubs on the default list. | upheld | Updated Spec Validation Commands to note enabling Backlog explicitly in existing stub-dependent tests in `app-threads.spec.js`. |
| mechanics | minor | `docs/guide/assistant-and-project-lead.md:11-15` directs readers to the pinned Project Lead row without noting lane filtering can hide it. | upheld | Updated Spec §5.3 to document Project Lead row visibility when all project threads are filtered out. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Hub board lane visibility storage, PUT route, thread list enrichment, API docs, and Node tests (Spec §1–2) | `viewer/app/boards.js`, `viewer/app/routes.js`, `viewer/app/API.md`, `viewer/test/project-board.test.js`, `viewer/test/app-thread-list.test.js` | standard (gpt / gpt-6.1-terra) | `wc-7db665847cbc-worker` | `node --test viewer/test/project-board.test.js viewer/test/app-thread-list.test.js machine/test/name-guard.test.js` | done |
| T2 | Projects board inline "Show in list" checkboxes, interaction/focus/poll handling, CSS, and browser tests (Spec §3) | `viewer/pages/project-board.js`, `viewer/pages/views.css`, `viewer/test/app-project-board.spec.js` | standard (gpt / gpt-6.1-terra) | `wc-7db665847cbc-worker-2` | `npm --prefix viewer run test:browser -- app-project-board.spec.js browser.spec.js` | done |
| T3 | Threads list & sidebar board-lane visibility filtering, Needs-you Project Lead & empty state, and browser tests (Spec §4) | `viewer/pages/threads.js`, `viewer/test/app-threads.spec.js` | standard (gpt / gpt-6.1-terra) | `wc-7db665847cbc-worker-3` | `npm --prefix viewer run test:browser -- app-threads.spec.js` | done |
| T4 | Update `docs/guide/` pages and `README.md` index, and remap shifted `Source:` line references (Spec §5) | `docs/guide/projects-and-tools.md`, `docs/guide/threads.md`, `docs/guide/stubs.md`, `docs/guide/assistant-and-project-lead.md`, `docs/guide/handoffs.md`, `docs/guide/README.md` | standard (gpt / gpt-6.1-terra) | `wc-7db665847cbc-worker-4` | Script verification of `Source:` `file:line` references + `git diff --check` | done |

## Log

- 2026-12-02: IDEA.md confirmed in thorough mode; PLAN.md created; overlap check ran (`session leads`), no overlapping threads found.
- 2026-12-02: Q1 (always show Needs you), Q2 (search includes unchecked groups), and Q3 (v2 mockups) settled; designer stopped; overlap look (b) ran, no overlaps; Spec written and status set to `ready-for-review`.
- 2026-12-02: Round 1 triaged (12 rows: 11 upheld, 1 downgraded to minor); all resolved in Spec and Round 2 started.
- 2026-12-02: Round 2 triaged (10 rows: 1 major upheld, 9 minor upheld); all resolved in Spec and Round 3 started.
- 2026-12-03: Round 3 clean (intent: no findings; mechanics: 1 major declined, 4 minor upheld and fixed). Added Mermaid flow diagram, set `status: approved`, ran Ready check, and posted approval card.
- 2026-12-03 — T1 accepted (band: scout): hub board lane visibility storage, PUT /boards/lanes/:lane, thread list enrichment, API docs, and 23/23 Node tests passing.
- 2026-12-03 — Choice: T2, `viewer/pages/views.css`: scoped header spacing and wrapping with `:has(.board-lane-vis)` so Topic and Quick manage retain their existing layout.
- 2026-12-03 — T2 accepted (band: scout): Projects board inline "Show in list" checkboxes, concurrent save reconciliation, focus/draft preservation, CSS, and 171/171 browser tests passing (1 existing skip).
- 2026-12-03 — T3 accepted (band: scout): Threads list & sidebar board-lane visibility filtering, Needs-you Project Lead & empty state, 7/7 new tests + both updated stub tests passing in Chromium & Firefox (1 pre-existing Chromium phone double-tap failure confirmed present pre-T3).
- 2026-12-03 — T4 accepted (band: scout): updated `docs/guide/` pages and `README.md`, remapped 57 shifted `Source:` line references (406 citations checked, 0 errors), `git diff --check` clean.

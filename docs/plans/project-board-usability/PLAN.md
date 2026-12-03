---
slug: project-board-usability
status: verifying
created: 2026-12-02
---

# Project board search and quick manage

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
| 1 | Quick manage starts off when opening the board and resets when switching projects. | Matches existing board toolbar state (`mode`, `filter`, `managing`) so the normal view is always the default entry point. | defaulted |
| 2 | Implement dragging with pointer events (movement threshold, click suppression, floating ghost preview, drop-target highlight) rather than HTML5 drag-and-drop. | Works reliably across Chromium, Firefox, and touch screens, and avoids colliding with the app's file-drop listeners. | defaulted |
| 3 | Preserve search input focus and selection across 5-second background polls, and defer background poll redraws while a drag is in progress. | Prevents typing or dragging from being wiped out by `wcPoller` refreshes (`viewer/pages/project-board.js:24`). | defaulted |
| 4 | On drop into a different column, optimistically update the card's placement in the UI, send `PUT /boards/items/:id`, and refresh; on error, show the board's error banner and restore server state. | Gives immediate visual feedback while keeping the server as the source of truth. | defaulted |
| 5 | Update `docs/guide/projects-and-tools.md` (and `docs/guide/README.md` if wording changes) in the same change. | Required by `CONTRIBUTING.md` whenever user-facing wheelchair behavior changes. | defaulted |
| 6 | Turning on "Quick manage" switches cards to compact draggable rows in whichever view is active (By topic drags between groups; By priority drags between priority lanes), hiding the Open/Start link and Move/Group dropdowns while Quick manage is on. | Fits more threads on screen, prevents accidental opens while grabbing cards, and supports dragging in both views. | user |
| 7 | Overlap with 11c3c30baf51: keep the plan as it is (full board search, Quick manage UI, and guide updates; thread 11c3c30baf51 was doing auto-placement in `viewer/app/boards.js` and `docs/guide/projects-and-tools.md`, not the board UI). (overlap card 12675a8c-c21b-497b-b44e-b0920b13632d) | Collin chose to keep this plan unchanged; the UI work is independent and guide edits merge cleanly. | user |
| 8 | On phone screens (`<=600px`), Quick manage uses hold-to-pick and hold-to-place instead of dragging: long-press a card to select it, which pins it to the top of the board as selected; scroll through columns (expanding or collapsing them as normal) and long-press a column (header or body) to place the card there; tap the pinned selected card once to cancel and return it to its original column. | Dragging on a phone fights scrolling; long-press to pick + sticky top slot + long-press to place keeps scrolling and column browsing natural. | user |
| 9 | The search bar performs live case-insensitive substring matching against each card's title, group name (including "Ungrouped"), priority lane label, and displayed status label, with a clear button and auto-expanding matching columns on phone. | Matches everything visible on a card without modifying the board API (`viewer/app/boards.js`). | user |
| 10 | Agreed mockups: `mockup-board-desktop-normal.html` (v1), `mockup-board-desktop-quick-manage.html` (v1), and `mockup-board-phone-quick-manage-v2.html` (v2). Confirmed that phone Quick manage (hold to pick, sticky top bar, hold to place, tap to cancel) works identically for both By priority (4 priority lanes) and By topic (groups + Ungrouped). | Collin approved the mockups and confirmed consistent mobile behavior across both board views. | user |

## Spec

```mermaid
flowchart TD
  Start["User turns Quick manage on"] --> Mode{"Screen width"}
  Mode -- "Desktop (>600px)" --> Drag["Drag compact card over another column"]
  Drag --> Drop{"Dropped on a different column?"}
  Drop -- "No / Escape" --> Cancel["Return card with no save"]
  Drop -- "Yes" --> Save["Move card right away and save to server"]
  Mode -- "Phone (<=600px)" --> HoldPick["Hold card to pin it at the top"]
  HoldPick --> Action{"Tap pinned card or hold a column?"}
  Action -- "Tap pinned card" --> Cancel
  Action -- "Hold a different column" --> Save
  Save --> Result{"Save succeeded?"}
  Result -- "Yes" --> Keep["Keep new column and refresh board"]
  Result -- "No" --> Rollback["Return card to old column and show error"]
```

### Mockups
- `docs/plans/project-board-usability/artifacts/mockup-board-desktop-normal.html` — Desktop normal board view with search bar and Quick manage switch off (`1280×800`).
- `docs/plans/project-board-usability/artifacts/mockup-board-desktop-quick-manage.html` — Desktop Quick manage ON (By topic) with compact draggable cards, lifted drag preview, and highlighted drop-target column (`1280×800`).
- `docs/plans/project-board-usability/artifacts/mockup-board-phone-quick-manage-v2.html` — Phone Quick manage ON with sticky selected-card top bar (tap to cancel), expandable columns, and hold-to-place cues (`390×844`).
- **Copy precedence:** Where sample copy in the mockups differs from existing app labels or this Spec, this Spec and the existing app win: priority lanes stay `Active`, `Up next`, `Backlog`, `Someday`; search placeholder is `"Search threads…"`; picked bar cue and hint lines follow the strings specified below.

### Files touched
- `viewer/pages/project-board.js` — Search bar state and filtering, Quick manage toggle, compact card rendering, desktop pointer drag-and-drop, phone hold-to-pick / hold-to-place, optimistic move reconciliation, poll/focus protection.
- `viewer/pages/views.css` — Styling for the search bar, Quick manage switch, hint line, compact cards, drag ghost, drop-target highlight, and phone sticky selected-card bar / hold feedback.
- `viewer/test/app-project-board.spec.js` — Playwright coverage (runs in both Chromium and Firefox via `viewer/test/firefox-specs.js`) for multi-character search typing, poll focus preservation, Quick manage toggle, desktop drag across groups and priority lanes (including verifying persistence across a page reload and that the other placement field is preserved), optimistic failure rollback, and phone hold-to-pick / hold-to-place / tap-to-cancel in both views (including reload persistence).
- `docs/guide/projects-and-tools.md` and `docs/guide/README.md` — Update the Project board guide answer to cover search and Quick manage, update all affected `Source:` line references (`CONTRIBUTING.md`), and update the guide index entry in `docs/guide/README.md`.

### Search bar
- Lives in `.board-toolbar` (following the agreed mockups).
- Contains `.board-search` wrapping an `<input type="text">` (or `type="search"`) with `aria-label="Search threads"` and `placeholder="Search threads…"`, plus a clear button (`aria-label="Clear search"`, text `×`) visible whenever the input value is non-empty.
- Clicking the clear button empties `searchQuery`, clears `searchExpanded`, re-renders immediately, and returns focus to the search input.
- Filtering: `q = searchQuery.trim().toLowerCase()`. When `q` is non-empty, an item matches if `q` is a case-insensitive substring of any of:
  1. `item.title`
  2. group display name (`data.groups.find(g => g.id === item.group)?.name || 'Ungrouped'`)
  3. priority lane display label (`Active`, `Up next`, `Backlog`, `Someday`)
  4. displayed status label (`item.needs_you ? 'Needs you' : item.is_stub ? 'Saved for later' : item.stage`)
- Search composes with the active opposite-dimension `filter` chip when Quick manage is OFF (an item must satisfy both `filter` and `searchQuery`). After a move, active search filtering applies immediately as usual (so if a search matched only the old group/lane name, the moved card leaves the filtered view).
- Column counts (`span.board-count`) reflect the visible items in that column (matching active filter and search, and excluding the currently picked phone card if any). Filter chips continue to show total counts per opposite dimension.
- Empty column text reads `'No matching threads'` when `searchQuery.trim()` is non-empty, and `'No threads'` otherwise.
- Phone expansion during search (`<=600px`): maintain a separate transient `searchExpanded` map (cleared whenever `searchQuery.trim()` changes or becomes empty). While `searchQuery.trim()` is non-empty, each column defaults to expanded if it has matching items (`items.length > 0`) and collapsed otherwise; tapping a column's `.board-chevron` toggles `searchExpanded[key]` without mutating the normal `expanded` map. Clearing search discards `searchExpanded` and restores `expanded`.
- Input & focus preservation: preserve the `.board-search` DOM node (and the input's focus and `selectionStart`/`selectionEnd`) across both foreground (`render(false)`) and background (`render(true)`) renders while the board stays mounted for the same project, so multi-character typing, move completions, and 5-second `wcPoller` refreshes never recreate the search input or drop characters. Preserve open/dirty `.board-create` and `.board-manage-panel` forms on **background polls and search-driven redraws** (typing in or clearing search), while normal `mutate()` foreground redraws (group create/rename/delete) still rebuild `.board-manage-panel` cleanly as before.
- State reset: `searchQuery` resets to `''` and `searchExpanded` clears on `mount()` (project switch) and `unmount()`.

### Quick manage switch and compact cards
- A "Quick manage" toggle button sits in `.board-toolbar` with `aria-pressed="true|false"`. It starts `false` on `mount()` and resets to `false` on project switch and `unmount()`.
- When Quick manage is turned ON:
  - Reset `filter = 'all'` and close `managing = false` (so hidden filter chips never silently hide threads while organizing).
  - Hide `.board-filters` and render a single `.board-qm-hint` line in its place:
    - Desktop (`>600px`): `"Drag a thread to another group to move it."` (By topic) or `"Drag a thread to another lane to move it."` (By priority).
    - Phone (`<=600px`): `"Hold a card to pick it, then hold a group to place it."` / `"Hold a card to pick it, then hold a lane to place it."` when nothing is picked, or `"Hold a group to place the selected card there."` / `"Hold a lane to place the selected card there."` while a card is picked.
- When Quick manage is turned OFF: cancel any active gesture/timers, clear `pickedId = null`, restore `.board-filters`, and render normal full cards (title, meta pills, Open/Start link, Move and Group `<select>` dropdowns).
- When Quick manage is ON:
  - The board container adds `.quick-manage`.
  - Works in both **By topic** (moving changes `group`; column `'none'` sends `group: null`) and **By priority** (moving changes `lane`).
  - Cards render in a compact layout matching the agreed Quick manage mockups: drag grip indicator (hidden on `<=600px`), thread title, and the single status pill (`Needs you`, `Saved for later`, or stage). The `.board-foot` (Open/Start link and Move/Group `<select>` dropdowns) is omitted so grabbing or holding a card never accidentally opens a thread.
  - Each column (`section.board-lane`) sets `data-col-id="<id>"` and each card (`article.board-card`) sets `data-item-id="<id>"` and `data-col-id="<id>"`.

### Gesture protection, optimistic moves, and teardown
- **Gesture poll & redraw deferral:** Track whether any pointer gesture is active (from `pointerdown` on a Quick manage card or phone placement column through `pointerup`, `pointercancel`, `Escape`, or hold completion). While a gesture is active, **all** background poll responses (both success and error) and settled `mutate()`, move, or `Start →` error redraws (`PUT`/`POST`/`DELETE`, including group create/rename/delete, card moves, and stub start errors) update state in memory (`data`, `pendingMoves`, `error`, `creating`) and defer calling `render()` until the active gesture ends.
- **Teardown:** Cancel all active hold timers, drag state, auto-scroll `requestAnimationFrame` loops, ghost elements, window pointer/scroll/key listeners, and `pickedId` on `unmount()`, `mount()` (project switch), `mode` switch (By priority ↔ By topic), turning Quick manage off, or crossing the `600px` responsive breakpoint (`matchMedia('(max-width: 600px)')` change event — only redrawing when Quick manage is on, using `render(true)` so open/dirty group forms are preserved while `.board-picked-bar` and `.board-qm-hint` update immediately).
- **Optimistic move reconciliation:** Track in-flight card moves for **both** Quick manage moves and normal-mode Move/Group `<select>` moves in one shared `pendingMoves` map (`itemId -> { field, value, prevValue, ticket, optimistic }`, cleared on `mount()`/`unmount()`).
  - Quick manage moves set `optimistic: true`; normal-mode `<select>` moves set `optimistic: false` (keeping existing normal-mode timing where the card moves once `PUT` settles, while still holding the per-card lock).
  - Before rendering (including after any background poll `GET`), overlay `pendingMoves` entries with `optimistic: true` onto the rendered items so a background poll cannot snap an in-flight Quick manage card back to its old column.
  - While an item has any entry in `pendingMoves` (whether `optimistic` is `true` or `false`), mark its card `.saving`, ignore starting a new desktop drag or phone pick on it, and disable its normal-mode Move/Group `<select>` dropdowns until its `PUT` settles, preventing overlapping out-of-order writes for the same card across either mode transition.
  - On `PUT /boards/items/<id>` success: clear `error = ''`, write the saved placement (`field: value`) directly onto the item in `data.items` before removing the entry from `pendingMoves` (if its ticket still matches), and call `refresh()`, so even if the follow-up `GET` fails the saved column stays displayed and a prior error banner does not linger.
  - On `PUT` failure: immediately restore `prevValue` on the item in `data.items`, remove the entry from `pendingMoves`, set `error = e.message`, and re-render (or defer re-render if another gesture is active, flushing as soon as it ends) so even if a subsequent `refresh()` also fails during a network drop, the card is already rolled back locally; then trigger a best-effort `refresh()`.

### Desktop drag-and-drop (`>600px`, Quick manage ON)
- Active only when Quick manage is ON and `!window.matchMedia('(max-width: 600px)').matches`.
- `.quick-manage .board-card` sets `touch-action: none` at `>600px` so touch laptops/tablets can drag without the browser hijacking the gesture for scrolling.
- Uses pointer events (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`) on `.board-card` (primary button only: `e.button === 0` for mouse; ignored if the item is in `pendingMoves`).
- Movement threshold: moving `>= 6px` (Euclidean distance) from `pointerdown` begins the drag.
- While dragging:
  - The source card receives `.dragging` styling.
  - A floating `.board-drag-ghost` (`position: fixed`, `pointer-events: none`, matching the source card's width) tracks the pointer.
  - Auto-scroll: run a `requestAnimationFrame` loop while the pointer is within `60px` of the top visible board edge (measured below `#app-nav`, using `var(--nav-h, 64px)`) or the bottom viewport edge, scrolling the window smoothly so wrapped topic rows and offscreen columns are reachable with both mouse and touch screens.
  - `document.elementFromPoint(lastX, lastY)` resolves the hovered `section.board-lane[data-col-id]` on both `pointermove` and `scroll`; if its `data-col-id` differs from the source card's column, that column gets `.drop-target` styling and displays a dashed `.board-drop-cue` (`"Drop here to move to <column name>"`, matching the agreed desktop Quick manage mockup).
  - Pressing `Escape` or firing `pointercancel` aborts the drag cleanly with no API call and flushes any deferred render.
- On `pointerup`:
  - Clean up ghost, `.dragging`, `.drop-target`, and window pointer/key listeners.
  - If dropped over a `section.board-lane[data-col-id]` different from the source column, apply the optimistic move (`group` with `'none'` → `null` in topic mode; `lane` in priority mode) and send `PUT /boards/items/<id>` per the reconciliation rules above.
  - If dropped on the same column or outside any column, make no API call and flush any deferred poll render.

### Phone hold-to-pick and hold-to-place (`<=600px`, Quick manage ON)
- Active when Quick manage is ON and `window.matchMedia('(max-width: 600px)').matches`. Desktop drag-and-drop is disabled at `<=600px`, and cards keep normal vertical touch scrolling (`touch-action: pan-y`).
- Works identically in both **By topic** (groups + Ungrouped) and **By priority** (Active, Up next, Backlog, Someday).
- Suppress `contextmenu` and set `user-select: none` (`-webkit-user-select: none`) and `-webkit-touch-callout: none` on `.quick-manage` cards and columns at `<=600px` so mobile browsers (including iOS Safari, Chrome, and Firefox) do not highlight text or open a selection callout during long-press.
- **Hold to pick (only when `pickedId` is null):**
  - `pointerdown` on a compact `.board-card` (not in `pendingMoves`) starts a `400ms` timer (adding `.holding` feedback). Moving `> 10px`, `pointerup`, or `pointercancel` before `400ms` cancels the timer and flushes any deferred poll render.
  - When the `400ms` hold completes, set `pickedId = item.id` and re-render.
- **Sticky selected bar:**
  - While `pickedId` is set, render a sticky `.board-picked-bar` pinned below the app header (`position: sticky; top: var(--nav-h, 64px); z-index: 15;` — below `#app-nav`'s `z-index: 20`) showing the picked card's title, single status pill, and the cue `"Tap to cancel · Hold a group to place"` (topic) or `"Tap to cancel · Hold a lane to place"` (priority).
  - Omit the picked card from its original column and exclude it from that column's visible `board-count` while it is held at the top.
  - Show a subtle `"Hold to place"` badge in each column header while `pickedId` is set.
  - Tapping/clicking the pinned card once clears `pickedId` and returns it to its original column with no API call.
  - Pressing `Escape`, toggling Quick manage off, switching `mode`, switching projects, or a background refresh where `pickedId` is no longer in `data.items` clears `pickedId`.
- **Hold to place (only when `pickedId` is set):**
  - While `pickedId` is set, holding anywhere inside a `section.board-lane[data-col-id]` (header or body, including over another card inside an expanded column, but ignoring `.board-chevron`) is **place-only** — it never starts a new pick.
  - Capture `targetColId` and `itemId = pickedId` at `pointerdown`, and start a `400ms` timer (adding `.holding` to the target column; cancelled if pointer moves `> 10px`, lifts early on `pointerup`, or fires `pointercancel`).
  - The user can scroll freely and tap `.board-chevron` to expand/collapse columns as normal while `pickedId` is set.
  - When the `400ms` hold completes:
    - If `targetColId` equals the captured item's current column, clear `pickedId` with no API call.
    - Otherwise, clear `pickedId`, apply the optimistic move for the captured `itemId` (`group` with `'none'` → `null` in topic mode; `lane` in priority mode), and send `PUT /boards/items/<id>` per the reconciliation rules above.

### Non-goals & boundaries
- Do not change `viewer/app/boards.js`, `viewer/app/routes.js`, or the `GET /boards` / `PUT /boards/items/:id` schema.
- Do not change how threads/stubs are created, opened, or archived.
- Do not remove or alter the normal-mode card dropdowns or Open/Start links.

### Validation commands
- `node --test viewer/test/project-board.test.js`
- `node --test machine/test/name-guard.test.js`
- `npm --prefix viewer run test:browser -- app-project-board.spec.js`
- `npm --prefix viewer run test:browser -- browser.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Clearing `pendingMoves` on `unmount()` could allow a second move if the user switches Board → Work → Board and moves the same card again while the first `PUT` is still in flight and gets overtaken in the hub's write queue. | Rare path (`realism.md`): requires unmounting Board, remounting Board, fetching `GET /boards`, and issuing a second move on the exact same card all within the sub-second window before a local `PUT` enters the write queue. | 4 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Quick manage mockups hide filter chips and show a hint line, but Spec omitted both and left active `filter` behavior undefined. | upheld | Added Quick manage filter reset (`filter = 'all'`, `managing = false`), hidden `.board-filters`, and `.board-qm-hint` strings. |
| intent | major | Playwright validation commands omit `viewer/playwright.config.js`. | upheld | Switched to `npm --prefix viewer run test:browser -- app-project-board.spec.js`. |
| intent | minor | Phone 400ms hold timers were not protected from 5s background poll redraws. | upheld | Extended poll deferral from `pointerdown` through completion/cancel for all desktop and phone gestures. |
| intent | minor | Missing `touch-action: none` on desktop Quick manage cards (`>600px` touch devices). | upheld | Added `touch-action: none` at `>600px` and `touch-action: pan-y` at `<=600px`. |
| intent | minor | Copy mismatches between mockup sample text and Spec/code. | upheld | Added explicit Copy precedence rule in Spec. |
| intent | minor | Ambiguous whether column count includes the phone picked card. | upheld | Specified picked card is omitted from its column and excluded from `board-count`. |
| intent | minor | Missing requirement to update `Source:` line references in `docs/guide/projects-and-tools.md`. | upheld | Required updating guide text, `Source:` line references, and `docs/guide/README.md`. |
| mechanics | blocking | Playwright validation commands omit viewer config (`Project(s) "chromium" not found`). | upheld | Switched to `npm --prefix viewer run test:browser -- app-project-board.spec.js`. |
| mechanics | major | While a phone card is pinned, holding another card in an expanded column matched both pick and place. | upheld | Made holding inside any column place-only while `pickedId` is set, capturing `itemId` and `targetColId` on `pointerdown`. |
| mechanics | major | Poll deferral started only after drag threshold and lacked teardown on unmount/view switch. | upheld | Deferred poll redraws from `pointerdown` and added full teardown on unmount, mount, mode switch, and Quick manage off. |
| mechanics | major | `top: 0` on `.board-picked-bar` collides with sticky `#app-nav` (`--nav-h`, `z-index: 20`). | upheld | Set `position: sticky; top: var(--nav-h, 64px); z-index: 15;`. |
| mechanics | major | Phone search auto-expand conflicted with manual collapse while a card is pinned. | upheld | Added transient `searchExpanded` map that defaults matching columns open, allows chevron toggles during search, and restores `expanded` when search clears. |
| mechanics | major | Optimistic move lacked reconciliation across background polls and concurrent moves of the same card. | upheld | Added `pendingMoves` map overlaid on renders and `.saving` lock preventing concurrent moves of the same card. |
| mechanics | major | Network drop failing both PUT and recovery GET left stale optimistic placement in UI. | upheld | Added immediate local rollback to `prevValue` on PUT failure before best-effort refresh. |
| mechanics | minor | Search input preservation covered background renders only, breaking live foreground typing. | upheld | Preserved `.board-search` DOM node and input focus/selection across both foreground and background renders. |
| mechanics | minor | `docs/guide/README.md` update was conditional rather than required per `CONTRIBUTING.md`. | upheld | Made both `docs/guide/projects-and-tools.md` (with `Source:` refs) and `docs/guide/README.md` required. |

### Round 2 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Validation commands updated to `npm --prefix viewer run test:browser -- app-project-board.spec.js`.
- Quick manage hides `.board-filters` (resetting `filter = 'all'` and `managing = false`) and displays `.board-qm-hint`.
- Added explicit copy precedence rule and excluded picked card from its column count.
- Added unified gesture poll deferral (from `pointerdown`), full teardown on unmount/switch, `touch-action: none` (`>600px`) / `pan-y` (`<=600px`), and `pendingMoves` optimistic reconciliation with immediate local rollback on PUT failure.
- Made phone holds place-only while `pickedId` is set, pinned `.board-picked-bar` below `#app-nav` (`top: var(--nav-h, 64px); z-index: 15`), and added transient `searchExpanded` map for phone search expansion.
- Extended `.board-search` input/focus preservation to both foreground and background renders.
- Required updating `docs/guide/projects-and-tools.md` (including `Source:` refs) and `docs/guide/README.md`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Desktop drag lacked edge auto-scroll and `scroll` drop-target re-check for offscreen wrapped topic rows. | upheld | Added `requestAnimationFrame` edge auto-scroll within 60px of top/bottom viewport edge and `elementFromPoint` re-check on `scroll`. |
| intent | minor | Unclear whether a card moved out of a group/lane currently matched by search disappears immediately. | upheld | Stated plainly that active search filtering applies immediately after a move. |
| intent | minor | Playwright test list did not explicitly require verifying Quick manage moves survive page reload. | upheld | Added reload persistence and other-field preservation assertions to `app-project-board.spec.js` test scope. |
| mechanics | major | Failed save or failed poll could redraw and interrupt an active drag or phone hold on another card. | upheld | Unified gesture deferral so all poll responses (success/error) and settled PUT updates defer `render()` while any gesture is active. |
| mechanics | major | Turning Quick manage off mid-save allowed normal `<select>` dropdowns to send a concurrent PUT for the same card. | upheld | Disabled Move/Group `<select>` controls on any card in `pendingMoves` until its PUT settles. |
| mechanics | major | Successful PUT cleared `pendingMoves` without updating `data.items`, so a failed follow-up GET could show the old column. | upheld | Write the saved field onto `data.items` on PUT success before removing `pendingMoves` and calling `refresh()`. |
| mechanics | major | Touch tablets `>600px` could not reach offscreen wrapped topic rows while dragging with `touch-action: none`. | upheld | Added `requestAnimationFrame` viewport-edge auto-scroll and `scroll` drop-target re-check during desktop drag. |
| mechanics | minor | Browser coverage needed explicit reload persistence and preservation of the untouched placement field. | upheld | Added reload persistence and other-field preservation assertions to `app-project-board.spec.js` test scope. |

### Round 3 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Unified gesture deferral to cover all background poll responses (success and error) and settled PUT completions/errors while any gesture is active.
- Disabled normal-mode Move/Group `<select>` dropdowns on cards with an entry in `pendingMoves`.
- Updated `data.items` with the saved field on PUT success before removing `pendingMoves` and refreshing.
- Added `requestAnimationFrame` edge auto-scroll (within 60px of top/bottom viewport edges) and `scroll` drop-target re-checking during desktop drags (`>600px`), with cleanup in teardown.
- Clarified that active search filtering applies immediately after a move.
- Added explicit reload-persistence and untouched-field-preservation assertions to `app-project-board.spec.js` coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Phone long-press can still select text or trigger iOS Safari callout if only `contextmenu` is suppressed. | upheld | Added `user-select: none`, `-webkit-user-select: none`, and `-webkit-touch-callout: none` on `.quick-manage` cards and columns at `<=600px`. |
| intent | minor | Desktop upward auto-scroll zone (`top: 0` + 60px) sits underneath sticky `#app-nav` (`--nav-h`). | upheld | Measured top auto-scroll zone from below `#app-nav` (`var(--nav-h, 64px)`). |
| intent | minor | PUT success did not clear `error = ''`, leaving a previous error banner visible after later moves succeed. | upheld | Explicitly cleared `error = ''` on PUT success. |
| intent | minor | Compact card pills wording allowed two pills while the agreed Quick manage mockup shows only the single status pill. | upheld | Specified compact cards show the single status pill matching the agreed Quick manage mockups. |
| intent | minor | Agreed desktop Quick manage mockup shows a `"Drop here to move to <column>"` cue inside the hovered target column. | upheld | Added `.board-drop-cue` (`"Drop here to move to <column name>"`) inside `.drop-target` columns. |
| mechanics | major | Normal Move/Group `<select>` moves bypassed `pendingMoves`, allowing an overlapping move if Quick manage was toggled ON mid-save. | upheld | Routed both Quick manage moves and normal Move/Group `<select>` moves through the same `pendingMoves` per-card lock. |
| mechanics | major | Foreground search redraws (`render(false)`) did not preserve open/dirty `.board-create` or `.board-manage-panel` forms, erasing unsaved group names/renames. | upheld | Extended dirty form preservation for `.board-create` and `.board-manage-panel` to foreground renders as well as background renders. |
| mechanics | minor | Settled `+ New group` POST during an active drag/hold could redraw the board mid-gesture. | upheld | Extended gesture redraw deferral to all settled `PUT`/`POST` mutation completions and errors (including `+ New group`). |
| mechanics | minor | Crossing the `600px` breakpoint (e.g. rotating phone) while `pickedId` is set left the card hidden with hold-to-place disabled. | upheld | Added `matchMedia('(max-width: 600px)')` change listener to teardown to cancel active gestures and clear `pickedId`. |
| mechanics | minor | Validation list omitted `node --test machine/test/name-guard.test.js` selected by `test-map.json` for `viewer/pages/**`. | upheld | Added `node --test machine/test/name-guard.test.js` to Validation commands. |

### Round 4 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Preserved open/dirty `.board-create` and `.board-manage-panel` forms across foreground search redraws as well as background redraws.
- Routed both Quick manage moves and normal Move/Group `<select>` moves through the same `pendingMoves` per-card lock.
- Extended gesture redraw deferral to all settled `PUT`/`POST` mutation completions and errors (including `+ New group`).
- Added `matchMedia('(max-width: 600px)')` change listener to teardown so crossing the responsive breakpoint cancels active gestures and clears `pickedId`.
- Cleared `error = ''` explicitly on `PUT` success.
- Measured desktop upward auto-scroll zone from below sticky `#app-nav` (`var(--nav-h, 64px)`).
- Specified compact Quick manage cards show only the single status pill, and `.drop-target` columns show a dashed `.board-drop-cue` (`"Drop here to move to <column name>"`), matching the agreed desktop Quick manage mockup.
- Added `user-select: none` (`-webkit-user-select: none`) and `-webkit-touch-callout: none` on `.quick-manage` cards and columns at `<=600px`.
- Added `node --test machine/test/name-guard.test.js` to Validation commands.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Preserving `.board-create`/`.board-manage-panel` on all foreground redraws freezes the Manage groups panel after rename/delete/add. | upheld | Narrowed form preservation to background polls and search-driven redraws only, leaving `mutate()` foreground redraws to rebuild the panel cleanly. |
| intent | minor | Breakpoint change teardown cleared `pickedId` without redrawing, leaving stale picked bar and hint text until the next poll. | upheld | Specified the `matchMedia('(max-width: 600px)')` change handler calls `render(false)` after cancelling. |
| intent | minor | Validation commands omitted `npm --prefix viewer run test:browser -- browser.spec.js` selected by `pick-tests.js` for committed mockup artifacts. | upheld | Added `npm --prefix viewer run test:browser -- browser.spec.js` to Validation commands. |
| mechanics | major | Preserving `.board-manage-panel` on all foreground renders leaves saved rename inputs dirty against old `defaultValue`, breaking `app-project-board.spec.js:44-50`. | upheld | Narrowed form preservation to background polls and search-driven redraws only, so `mutate()` foreground redraws rebuild the panel cleanly. |
| mechanics | major | Clearing `pendingMoves` on `unmount()` could allow a second move after a Work → Board tab switch while the first PUT is still in flight. | accepted-risk | Rare path (`realism.md`): sub-second multi-step race across tab unmount/remount/GET/second move; recorded in Accepted Risks. |
| mechanics | minor | Gesture redraw deferral omitted group `DELETE` mutations. | upheld | Extended gesture redraw deferral to all settled `mutate()` completions and errors (`PUT`/`POST`/`DELETE`). |
| mechanics | minor | Making normal `<select>` moves render optimistically would cause existing `app-project-board.spec.js` tests to read `boards.json` before `PUT` commits. | upheld | Normal `<select>` moves use `optimistic: false` in `pendingMoves` (holding the shared per-card lock without changing normal-mode render timing). |
| mechanics | minor | Validation commands omitted `npm --prefix viewer run test:browser -- browser.spec.js`. | upheld | Added `npm --prefix viewer run test:browser -- browser.spec.js` to Validation commands. |

### Round 5 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:**
- Narrowed `.board-create` and `.board-manage-panel` dirty form preservation to background polls and search-driven redraws only (so `mutate()` foreground redraws rebuild `.board-manage-panel` cleanly on group create/rename/delete).
- Kept normal-mode `<select>` moves non-optimistic (`optimistic: false` in `pendingMoves`) while still sharing the per-card in-flight lock with Quick manage moves.
- Extended gesture redraw deferral to all settled `mutate()` completions and errors (`PUT`/`POST`/`DELETE`).
- Made the `matchMedia('(max-width: 600px)')` breakpoint change handler call `render(false)` after cancelling gestures and clearing `pickedId`.
- Added `npm --prefix viewer run test:browser -- browser.spec.js` to Validation commands.
- Recorded the Board → Work → Board sub-second `unmount()` race in `## Accepted Risks`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Breakpoint change handler calling `render(false)` could clear an open dirty group form when rotating a phone across 600px. | upheld | Restricted breakpoint redraw to when Quick manage is on and used `render(true)` so open/dirty group forms are preserved. |
| intent | minor | Picked bar wording `"status/opposite pill"` was ambiguous versus the single status pill in compact cards and the agreed phone mockup. | upheld | Changed picked bar wording to `"single status pill"`. |
| mechanics | major | Breakpoint change handler calling `render(false)` could clear an open dirty group form on phone rotation across 600px. | downgraded (minor) | Only occurs if rotating a phone across 600px mid-typing a group name; fixed by only redrawing when Quick manage is on and using `render(true)` to preserve open/dirty forms. Listed on approval card. |
| mechanics | minor | Failed `Start →` stub request calls `render(false)` directly outside `mutate()` and could redraw mid-gesture. | upheld | Included `Start →` error redraws in the gesture deferral rule. |
| mechanics | minor | Phone hold-to-place timer cancellation did not explicitly name `pointercancel`. | upheld | Explicitly cancelled the hold-to-place timer on `pointercancel` in addition to movement `> 10px` and `pointerup`. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Implement board search bar, Quick manage toggle, compact cards, desktop pointer drag-and-drop, phone hold-to-pick/place, optimistic move reconciliation, poll/focus protection, and CSS matching mockups | `viewer/pages/project-board.js`, `viewer/pages/views.css` | standard / gpt-6.1-terra | wc-fd891ce1f25f-worker | `node --test viewer/test/project-board.test.js`; `node --test machine/test/name-guard.test.js`; `npm --prefix viewer run test:browser -- app-project-board.spec.js` | done |
| T2 | Add Chromium+Firefox Playwright browser tests for search, poll/form focus preservation, Quick manage desktop drag, rollback, and phone hold-to-pick/place in both views | `viewer/test/app-project-board.spec.js` | standard / gpt-6.1-terra (effort: high — escalated after t2-2 hit fails-twice guardrail) | wc-fd891ce1f25f-worker-6 | `npm --prefix viewer run test:browser -- app-project-board.spec.js` | done |
| T3 | Update Project board user guide, guide index, and script-remapped `Source:` line references | `docs/guide/projects-and-tools.md`, `docs/guide/README.md` | standard / gpt-6.1-terra | wc-fd891ce1f25f-worker-4 | `node --test viewer/test/project-board.test.js` | done |

## Log

- 2026-12-02: Created PLAN.md after IDEA.md confirmed and MAP.md landed. Checked `session leads` and messaged `wc-11c3c30baf51-lead` ("Auto-place threads into groups") to check for overlap in `boards.js` or `docs/guide/projects-and-tools.md`.
- 2026-12-02 — Choice: T1, viewer/pages/views.css: reduced topic column minimum width to 200px to fit four columns at the 1280×800 desktop viewport.
- 2026-12-02 — Choice: T1, viewer/pages/project-board.js: used a 12px per-frame edge-scroll increment and (clientX + 12, clientY + 12) pointer-offset ghost placement.
- 2026-12-02 — Choice: T1, visual fixture: seeded five threads in Ungrouped and three empty groups for visual verification screenshots.
- 2026-12-02 — T1 accepted (band: scout): implemented board search bar, Quick manage mode (desktop drag-and-drop, phone hold-to-pick/place), optimistic move reconciliation, poll/focus protection, and CSS styling matching all three agreed mockups.
- 2026-12-02 — T3 sent back (band: scout): attempt 1 pruned valid pre-existing `Source:` citations from two unrelated sections of `docs/guide/projects-and-tools.md`; tightened brief to scope edits strictly to the Projects Board section and started fresh attempt `t3-2` (`wc-fd891ce1f25f-worker-4`).
- 2026-12-02 — T2 sent back (band: scout): re-running `app-project-board.spec.js` hit a Firefox reload race where `By topic` was clicked immediately after `page.reload()` before `GET /boards` finished rendering cards; tightened brief to wait for `.board-card` count after `page.reload()` before clicking toolbar buttons and started fresh attempt `t2-2` (`wc-fd891ce1f25f-worker-5`).
- 2026-12-02 — Choice: T3, docs/guide/projects-and-tools.md and docs/guide/README.md: updated heading and index anchor to "How do I search and manage the Projects Board?".
- 2026-12-02 — Choice: T3, docs/guide/projects-and-tools.md: used line similarity to resolve five changed source lines after the exact `SequenceMatcher` remap.
- 2026-12-02 — T3 accepted (band: scout): updated Projects Board user guide, index entry, and all 43 Board `Source:` line references without touching unrelated sections.
- 2026-12-02 — T2 escalated (effort: high, attempt t2-3, `wc-fd891ce1f25f-worker-6`): attempt 2 (`wc-fd891ce1f25f-worker-5`) hit its fails-twice guardrail on phone fixture setup (`+ New group` vs `+ Group`) and a card-count assertion; added API fixture seeding and ghost-exclusion tips to the brief.
- 2026-12-02 — Choice: T2, viewer/test/app-project-board.spec.js: used separate API-seeded projects per scenario to isolate state across parallel browser workers.
- 2026-12-02 — Choice: T2, viewer/test/app-project-board.spec.js: split the search assertions into two tests so every lane and status label can be exercised independently of the count and filter fixture.
- 2026-12-02 — Choice: T2, viewer/test/app-project-board.spec.js: used real mouse pointer events for phone holds at the phone viewport, exercising the pointer handlers in both browser engines.
- 2026-12-02 — T2 accepted (band: scout): added Chromium+Firefox browser coverage for Project Board search, poll/form focus preservation, Quick manage toggle/hints/compact cards, desktop drag-and-drop, optimistic rollback/locking/refresh deferral, and phone search/hold-to-pick/hold-to-place/breakpoint teardown (32/32 tests passing).
- 2026-12-02 — Choice: R1, viewer/test/app-project-board.spec.js: gated the next GET /api/boards refresh and observed detachment of the pre-refresh card to prove the refresh render completed.
- 2026-12-02 — Choice: R1, viewer/test/app-project-board.spec.js: applied the same refresh gate to successful moves before later desktop and phone gestures.
- 2026-12-02 — R1 accepted (band: scout): eliminated the post-failure and post-move GET /api/boards refresh race in `viewer/test/app-project-board.spec.js` (`--repeat-each=10` 20/20 passed, full spec 32/32 passed across Chromium and Firefox).

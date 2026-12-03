---
slug: project-board-usability
status: ready-for-review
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

### Mockups
- `docs/plans/project-board-usability/artifacts/mockup-board-desktop-normal.html` — Desktop normal board view with search bar and Quick manage switch off (`1280×800`).
- `docs/plans/project-board-usability/artifacts/mockup-board-desktop-quick-manage.html` — Desktop Quick manage ON (By topic) with compact draggable cards, lifted drag preview, and highlighted drop-target column (`1280×800`).
- `docs/plans/project-board-usability/artifacts/mockup-board-phone-quick-manage-v2.html` — Phone Quick manage ON with sticky selected-card top bar (tap to cancel), expandable columns, and hold-to-place cues (`390×844`).

### Files touched
- `viewer/pages/project-board.js` — Search bar state and filtering, Quick manage toggle, compact card rendering, desktop pointer drag-and-drop, phone hold-to-pick / hold-to-place, poll/focus protection.
- `viewer/pages/views.css` — Styling for the search bar, Quick manage switch, compact cards, drag ghost, drop-target highlight, and phone sticky selected-card bar / hold feedback.
- `viewer/test/app-project-board.spec.js` — Playwright coverage (runs in both Chromium and Firefox via `viewer/test/firefox-specs.js`) for search, poll focus preservation, Quick manage toggle, desktop drag across groups and priority lanes, and phone hold-to-pick / hold-to-place / tap-to-cancel in both views.
- `docs/guide/projects-and-tools.md` (and `docs/guide/README.md` if needed) — Document the board search bar and Quick manage behavior per `CONTRIBUTING.md`.

### Search bar
- Lives in `.board-toolbar` (following the agreed mockups).
- Contains an `<input type="search">` (or `<input type="text">` styled cleanly) with `aria-label="Search threads"` and `placeholder="Search threads…"`, plus a clear button (`aria-label="Clear search"`, text `×`) shown whenever the input value is non-empty.
- Clicking the clear button empties `searchQuery`, re-renders immediately, and returns focus to the search input.
- Filtering: `q = searchQuery.trim().toLowerCase()`. When `q` is non-empty, an item matches if `q` is a case-insensitive substring of any of:
  1. `item.title`
  2. group display name (`data.groups.find(g => g.id === item.group)?.name || 'Ungrouped'`)
  3. priority lane display label (`Active`, `Up next`, `Backlog`, `Someday`)
  4. displayed status label (`item.needs_you ? 'Needs you' : item.is_stub ? 'Saved for later' : item.stage`)
- Search composes with the active opposite-dimension `filter` chip (an item must satisfy both `filter` and `searchQuery`).
- Column counts (`span.board-count`) reflect the visible items matching both filter and search. Filter chips continue to show total counts per opposite dimension.
- Empty column text reads `'No matching threads'` when `searchQuery.trim()` is non-empty, and `'No threads'` otherwise.
- Phone auto-expand (`<=600px`): while `searchQuery.trim()` is non-empty, any column with at least one matching item renders expanded without mutating the stored `expanded` map, so clearing the search restores the user's previous manual expansion state.
- Background poll protection: `render(true)` preserves the search input node (or restores focus and `selectionStart`/`selectionEnd` on the search input) so 5-second `wcPoller` refreshes never drop typed text or steal focus.
- State reset: `searchQuery` resets to `''` on `mount()` (project switch) and `unmount()`.

### Quick manage switch and compact cards
- A "Quick manage" switch/button sits in `.board-toolbar` with `aria-pressed="true|false"`. It starts `false` on `mount()` and resets to `false` on project switch and `unmount()`.
- Switching Quick manage off immediately clears any active desktop drag or phone picked item (`pickedId = null`).
- When Quick manage is OFF: cards keep their existing full layout (title, meta pills, Open/Start link, Move and Group `<select>` dropdowns).
- When Quick manage is ON:
  - The board container adds a `.quick-manage` class.
  - Works in both **By topic** (moving changes `group`; column `'none'` sends `group: null`) and **By priority** (moving changes `lane`).
  - Cards render in a compact layout: drag grip indicator (hidden on `<=600px` phone screens), thread title, and compact status/opposite-dimension pill(s). The `.board-foot` (Open/Start link and Move/Group `<select>` dropdowns) is omitted so grabbing or holding a card never accidentally opens a thread.
  - Each column (`section.board-lane`) sets `data-col-id="<id>"` and each card (`article.board-card`) sets `data-item-id="<id>"` and `data-col-id="<id>"`.

### Desktop drag-and-drop (`>600px`, Quick manage ON)
- Active only when Quick manage is ON and `!window.matchMedia('(max-width: 600px)').matches`.
- Uses pointer events (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`) on `.board-card` (primary button only: `e.button === 0` for mouse).
- Movement threshold: moving `>= 6px` (Euclidean distance) from `pointerdown` begins the drag.
- While dragging:
  - The source card receives `.dragging` styling.
  - A floating `.board-drag-ghost` (`position: fixed`, `pointer-events: none`, matching the source card's width) tracks the pointer.
  - `document.elementFromPoint(e.clientX, e.clientY)` resolves the hovered `section.board-lane[data-col-id]`; if its `data-col-id` differs from the source card's column, that column gets `.drop-target` styling.
  - Background poll redraws (`render(true)`) are deferred while a drag is active (keeping the latest fetched `data` in memory and rendering it once the drag finishes).
  - Pressing `Escape` or firing `pointercancel` aborts the drag cleanly with no API call.
- On `pointerup`:
  - Clean up ghost, `.dragging`, `.drop-target`, and window pointer/key listeners.
  - If dropped over a `section.board-lane[data-col-id]` different from the source column:
    - Optimistically update the item's `group` (in `topic` mode, `'none'` → `null`) or `lane` (in `priority` mode) in `data.items` and re-render immediately.
    - Send `PUT /boards/items/<id>` with `{ ...identity, [field]: nextValue }` via `mutate()`, then refresh from server.
    - On request error, display `.board-error` and refresh from server so the card snaps back to its authoritative column.
  - If dropped on the same column or outside any column, do nothing (no API call) and flush any deferred poll data.

### Phone hold-to-pick and hold-to-place (`<=600px`, Quick manage ON)
- Active when Quick manage is ON and `window.matchMedia('(max-width: 600px)').matches`. Desktop drag-and-drop is disabled at `<=600px`.
- Works identically in both **By topic** (groups + Ungrouped) and **By priority** (Active, Up next, Backlog, Someday).
- **Hold to pick:**
  - `pointerdown` on a compact `.board-card` starts a `400ms` timer (with subtle hold feedback class `.holding`). Moving `> 10px` (scrolling), `pointerup`, or `pointercancel` before `400ms` cancels the timer cleanly so normal scrolling is unaffected.
  - Suppress `contextmenu` on Quick manage cards and columns on phone so mobile browsers do not open a text-selection menu during long-press.
  - When the `400ms` hold completes, set `pickedId = item.id` and re-render.
- **Sticky selected bar:**
  - While `pickedId` is set, render a sticky `.board-picked-bar` at the top of the board (`position: sticky; top: 0; z-index: ...`) showing the picked card's title, status/opposite pill, and a short cue (`Tap to cancel · Hold a group to place` in topic mode, `Tap to cancel · Hold a lane to place` in priority mode).
  - The picked card is omitted (or rendered as a muted slot) from its original column while held at the top.
  - Tapping/clicking the pinned card once clears `pickedId` and returns it to its original column with no API call.
  - Pressing `Escape`, toggling Quick manage off, switching `mode` (By priority ↔ By topic), switching projects, or a background refresh where `pickedId` is no longer in `data.items` clears `pickedId`.
- **Hold to place:**
  - While `pickedId` is set, the user can scroll freely and tap column `.board-chevron` buttons to expand or collapse columns as normal.
  - `pointerdown` on any `section.board-lane[data-col-id]` (header or body, ignoring clicks/presses on `.board-chevron`) starts a `400ms` timer (cancelled if pointer moves `> 10px` or lifts early).
  - When the `400ms` hold completes:
    - If target `colId` equals the picked item's current column, clear `pickedId` with no API call.
    - Otherwise, clear `pickedId`, optimistically update `data.items`, call `PUT /boards/items/<id>` (`group` in topic mode with `'none'` → `null`; `lane` in priority mode), and refresh (showing `.board-error` and reverting on failure).

### Non-goals & boundaries
- Do not change `viewer/app/boards.js`, `viewer/app/routes.js`, or the `GET /boards` / `PUT /boards/items/:id` schema.
- Do not change how threads/stubs are created, opened, or archived.
- Do not remove or alter the normal-mode card dropdowns or Open/Start links.

### Validation commands
- `node --test viewer/test/project-board.test.js`
- `npx --prefix viewer playwright test viewer/test/app-project-board.spec.js --project=chromium`
- `npx --prefix viewer playwright test viewer/test/app-project-board.spec.js --project=firefox`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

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

- 2026-12-02: Created PLAN.md after IDEA.md confirmed and MAP.md landed. Checked `session leads` and messaged `wc-11c3c30baf51-lead` ("Auto-place threads into groups") to check for overlap in `boards.js` or `docs/guide/projects-and-tools.md`.

---
slug: project-board-usability
status: planning
created: 2026-12-02
---

# Project board search and quick manage

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q4: Agree the mockups
- **Context:** Three mockups are posted: `mockup-board-desktop-normal.html` (1280×800), `mockup-board-desktop-quick-manage.html` (1280×800), and `mockup-board-phone-quick-manage-v2.html` (390×844, updated with hold-to-pick, sticky top bar, hold-to-place, and tap-to-cancel).
- **Options:** Agree the mockups or request revisions.
- **Recommendation:** Agree if they match what Collin wants.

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

## Spec

### Search bar
- A search input sits in the board toolbar (`type="search"` or text input with an accessible label "Search threads" and placeholder "Search threads…"), accompanied by a clear button (`×`) when non-empty.
- Typing filters visible cards immediately (case-insensitive substring match against trimmed query) across each item's:
  - `title`
  - group name (`data.groups` name, or `"Ungrouped"` when `item.group` is null/empty)
  - priority lane label (`Active`, `Up next`, `Backlog`, `Someday`)
  - displayed status label (`Needs you`, `Saved for later`, or `item.stage`)
- Search composes with the active opposite-dimension filter chip (a card must satisfy both filter chip and search query). Column counts reflect the visible (filtered + searched) items in each column.
- When a non-empty search query is active on phone (`<=600px`), columns with at least one matching card automatically display expanded (without losing the user's normal manual expansion state once the search is cleared).
- Background 5-second polls preserve the search input element, its value, focus, and cursor selection.

### Quick manage mode
- A "Quick manage" toggle button/switch sits in the board toolbar (`aria-pressed="true|false"`), starting off on mount and resetting on project switch.
- When Quick manage is ON:
  - Cards render in a compact layout showing a drag grip indicator, thread title, and compact status/opposite-dimension pill(s); the Open/Start link and Move/Group `<select>` dropdowns are hidden so users can grab cards without accidentally opening a thread.
  - Dragging works on desktop (`>600px`) in whichever view is active: in **By topic**, dropping a card onto another column updates its `group` (`null` for Ungrouped); in **By priority**, dropping a card onto another column updates its `lane`.
  - Desktop dragging uses pointer events (movement threshold, click suppression, floating ghost preview, drop-target column highlight), sends `PUT /boards/items/:id` with optimistic UI update, and refreshes from the server (showing the error banner and reverting on failure).
  - On phone (`<=600px`), Quick manage uses hold-to-pick / hold-to-place instead of dragging:
    - Long-pressing a card selects it and pins it in a sticky "selected" slot at the top of the board (showing a subtle hint that tapping it cancels and returns it).
    - While a card is selected, the user can scroll freely and expand/collapse columns normally.
    - Long-pressing any target column (its header or content area) places the selected card into that column (sending `PUT /boards/items/:id` with optimistic update and refresh, same error handling as desktop) and clears the selection.
    - Tapping the pinned selected card once cancels selection and returns it to its original column without calling the API.
- When Quick manage is OFF, cards keep their existing full layout (Open/Start link and Move/Group dropdowns).

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

*(Not started yet.)*

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: Created PLAN.md after IDEA.md confirmed and MAP.md landed. Checked `session leads` and messaged `wc-11c3c30baf51-lead` ("Auto-place threads into groups") to check for overlap in `boards.js` or `docs/guide/projects-and-tools.md`.

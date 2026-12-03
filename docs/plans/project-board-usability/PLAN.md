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

### Q2: How should Quick manage moving work on a phone screen?
- **Context:** On desktop, columns sit side-by-side. On phone screens (<=600px), columns stack vertically and start collapsed behind chevrons.
- **Options:**
  - `drag-and-tap`: Drag a card's handle onto any column header (even collapsed ones), or tap a card then tap a column header to move it in two taps.
  - `drag-only`: Drag a card's handle onto any column or collapsed header, auto-scrolling near screen edges.
  - `tap-only`: No touch dragging on phone; tap a card in Quick manage to pick a destination column directly.
- **Recommendation:** `drag-and-tap` — dragging works when columns are close, and tap-to-move saves scrolling a long vertical stack on a phone.

### Q3: What should the search bar match?
- **Context:** Today the board API sends each thread's title, stage, status (`needs_you`, `is_stub`), lane, and group. Stub summaries (descriptions of Saved for later ideas) are stored on the thread but not currently sent in `GET /boards`.
- **Options:**
  - `board-fields`: Title, group name, priority lane, and status (live substring match, no API schema change).
  - `include-stub-summary`: Same as above, plus search inside saved-for-later stub summaries (adds summary text to `GET /boards` items).
  - `title-only`: Thread titles only.
- **Recommendation:** `include-stub-summary` or `board-fields` — lean `board-fields` unless Collin frequently searches saved-for-later descriptions; ask Collin directly.

### Q4: Agree the mockups
- **Context:** Initial desktop and phone mockups are being prepared by the designer for the board with search bar and Quick manage mode.
- **Options:** Agree the mockups or request revisions.
- **Recommendation:** Review once the designer posts the mockups.

### Overlap with 11c3c30baf51 (Auto-place threads into groups): both threads touch `docs/guide/projects-and-tools.md`, and may both touch `viewer/app/boards.js` if search includes stub summaries.
- **Context:** Thread `11c3c30baf51` ("Auto-place threads into groups") is planning auto-placement of ungrouped threads into groups, touching `viewer/app/boards.js` and `docs/guide/projects-and-tools.md`, but not `viewer/pages/project-board.js` or `viewer/pages/views.css`.
- **Options:** Keep the plan as it is, or leave `viewer/app/boards.js` (stub-summary search) out of this plan.
- **Recommendation:** Keep the plan as it is (the UI work does not conflict, and guide edits merge cleanly).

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

## Spec

### Quick manage mode
- A "Quick manage" toggle button/switch sits in the board toolbar (`aria-pressed="true|false"`), starting off on mount and resetting on project switch.
- When Quick manage is ON:
  - Cards render in a compact layout showing a drag grip indicator, thread title, and compact status/opposite-dimension pill(s); the Open/Start link and Move/Group `<select>` dropdowns are hidden so users can grab cards without accidentally opening a thread.
  - Dragging works in whichever view is active: in **By topic**, dropping a card onto another column updates its `group` (`null` for Ungrouped); in **By priority**, dropping a card onto another column updates its `lane`.
  - Dragging uses pointer events (movement threshold, click suppression, floating ghost preview, drop-target column highlight), sends `PUT /boards/items/:id` with optimistic UI update, and refreshes from the server (showing the error banner and reverting on failure).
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

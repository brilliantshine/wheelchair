---
slug: mockup-rect-comment
status: ready-for-review
created: 2026-12-01
---

# Rectangle drag-select for mockup spot comments

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all open questions are settled.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Support rectangle drag-select on both inline mockup cards in the thread and the full-size picture page via the shared `WCDiagram.spot` control. | Both surfaces share `WCDiagram.spot`, so keeping behavior consistent everywhere avoids surprises. | defaulted |
| 2 | Use a 6 screen-pixel drag threshold (matching `picture-viewport.js` `DRAG_PX = 6`): movement below 6 px places a single dot as today; movement of 6 px or more draws a rectangle from press to release. | Reuses the viewport's existing click-vs-drag threshold and avoids accidental tiny rectangles from shaky taps. | defaulted |
| 3 | Normalize rectangle coordinates regardless of drag direction to top-left `(x1, y1)` and bottom-right `(x2, y2)` in rounded, clamped mockup pixels (`0..width-1`, `0..height-1`). | Gives the designer a consistent, unambiguous bounding box regardless of which corner the user started dragging from. | defaulted |
| 4 | Format rectangle spot comments as `Comment on mockup "<title>" (docs/plans/<plan>/<dir>/<file>.html, <width>x<height>) at x=<x1>..<x2>, y=<y1>..<y2>: <comment>`, keeping the existing point format `at x=<x>, y=<y>: <comment>` unchanged. | Starts with the same `Comment on mockup` prefix, stays short and readable in chat bubbles, and clearly distinguishes a range from a point. | defaulted |
| 5 | Clicking or dragging again in spot mode replaces the current dot or rectangle while preserving any typed comment text in the draft box. | Matches how clicking today moves the existing pin without wiping the draft text. | defaulted |
| 6 | Skip starting a designer for mockups; style the selection rectangle to match the existing red spot-comment pin (`#e5484d` border with contrast outline and light translucent fill). | Only adds a simple selection box on the existing transparent overlay, which is a trivial visual addition. | defaulted |
| 7 | On the full-size picture page in spot-comment mode, a single-pointer drag starting on the mockup draws a rectangle instead of panning. Pinch/two-finger drag, scroll-wheel zoom, zoom buttons, and dragging outside the mockup frame still move or zoom the view. | Matches the direct click-for-dot / drag-for-rectangle model with no extra toolbar toggle. | user |

## Spec

### 1. Shared spot-comment click-and-drag control (`viewer/pages/diagram.js`)

- **Draft state:** Each draft in `drafts` (keyed by `opts.key`) stores `selection`: `null`, `{ kind: 'point', x, y }`, or `{ kind: 'rect', x1, y1, x2, y2 }`, along with `active`, `text`, `pending`, `error`, and `paint`.
- **DOM elements inside `.spot-layer`:** Keep `.spot-pin` for point selections and add `.spot-rect` (`div.spot-rect`, initially `hidden`) for rectangle selections.
- **Coordinate mapping:** Convert `(clientX, clientY)` to integer mockup pixels using `layer.getBoundingClientRect()` with independent `sx = r.width / spec.width` and `sy = r.height / spec.height` (ignoring input if `!(sx > 0 && sy > 0)`), rounded with `Math.round` and clamped to `[0, spec.width - 1]` and `[0, spec.height - 1]`.
- **Pointer gesture handling (replacing `layer`'s `click` listener):**
  - On `pointerdown` on `layer`:
    - Ignore if `!d || !d.active || d.pending`.
    - Ignore non-primary mouse buttons (`ev.pointerType === 'mouse' && ev.button !== 0`).
    - If a drag is already active on `layer` from another `pointerId`, cancel that drag (multi-touch / pinch takes over) and return.
    - Record an active drag `{ id: ev.pointerId, startClientX: ev.clientX, startClientY: ev.clientY, startX, startY, moved: false, rect: null }` where `(startX, startY)` are the clamped mockup coordinates at `pointerdown`.
    - Attach temporary `window` listeners for `pointerdown`, `pointermove`, `pointerup`, and `pointercancel`, and remove them whenever the drag finishes or is cancelled (so card redraws never leak listeners).
  - On `window` `pointerdown` while a drag is active: if `ev.pointerId !== drag.id`, cancel the drag and restore the visual state to `d.selection`.
  - On `window` `pointermove` while a drag is active (matching `drag.id`):
    - If `ev.pointerType === 'mouse' && (ev.buttons & 1) === 0`, cancel the drag and restore visual state.
    - If `!drag.moved`: check `Math.hypot(ev.clientX - drag.startClientX, ev.clientY - drag.startClientY) >= 6`. Once reached, set `drag.moved = true` and call `layer.setPointerCapture(ev.pointerId)` inside a `try/catch`.
    - When `drag.moved` is true: compute current clamped mockup coordinates `(curX, curY)`, normalize to `x1 = Math.min(drag.startX, curX)`, `y1 = Math.min(drag.startY, curY)`, `x2 = Math.max(drag.startX, curX)`, `y2 = Math.max(drag.startY, curY)`, store as `drag.rect`, and repaint the live preview (showing `.spot-rect` and hiding `.spot-pin`).
  - On `layer` `lostpointercapture` or `window` `pointercancel` (matching `drag.id`) while a drag is active: cancel the drag and repaint `d.selection` unchanged.
  - On `window` `pointerup` while a drag is active (matching `drag.id`):
    - Clean up listeners and release drag state.
    - If `opts.canPlace && !opts.canPlace()`, do not update `d.selection`; repaint `d.selection` unchanged.
    - If `drag.moved`: compute final clamped, normalized `(x1, y1, x2, y2)` from `drag.startX, drag.startY` and release `(curX, curY)`. If `x1 === x2 && y1 === y2` (zero-area drag that returned to its exact starting mockup pixel), store `{ kind: 'point', x: x1, y: y1 }`; otherwise store `{ kind: 'rect', x1, y1, x2, y2 }`.
    - If `!drag.moved`: compute clamped mockup coordinates `(x, y)` at `ev.clientX, ev.clientY` and store `{ kind: 'point', x, y }`.
    - Clear `d.error = ''` and call `d.paint()`.
  - `discard()` cancels any active drag before clearing the draft.
- **Visual rendering in `paint()`:**
  - `placed` is `d.selection !== null`. `onToggle(on, on && placed)` fires on changes to `(on, placed)` just as today.
  - When a live drag preview (`drag && drag.moved && drag.rect`) is active, hide `.spot-pin` and show `.spot-rect` for `drag.rect`.
  - Otherwise, when `d.selection` is `{ kind: 'point', x, y }`: show `.spot-pin` at `left = (x / spec.width * 100)%`, `top = (y / spec.height * 100)%` and hide `.spot-rect`.
  - When `d.selection` is `{ kind: 'rect', x1, y1, x2, y2 }`: hide `.spot-pin` and show `.spot-rect` at `left = (x1 / spec.width * 100)%`, `top = (y1 / spec.height * 100)%`, `width = ((x2 - x1 + 1) / spec.width * 100)%`, `height = ((y2 - y1 + 1) / spec.height * 100)%`.
  - Replacing a selection (clicking after a rectangle, or dragging after a dot) updates `d.selection` while keeping `d.text` intact.
  - Textarea and Send button remain enabled whenever `placed && !d.pending` (and Send also requires `d.text.trim().length > 0`).
- **Message formatting (`spotText`):**
  - Point: `Comment on mockup "<title>" (docs/plans/<plan>/<dir>/<file>.html, <width>x<height>) at x=<x>, y=<y>: <comment>` (unchanged).
  - Rectangle: `Comment on mockup "<title>" (docs/plans/<plan>/<dir>/<file>.html, <width>x<height>) at x=<x1>..<x2>, y=<y1>..<y2>: <comment>`.
- **Inline hint text:** Update `.spot-hint` text in `diagram.js` to `'Click or drag on the mockup to mark a spot or area.'`.

### 2. Full-size picture viewport cooperation (`viewer/pages/picture-viewport.js`)

- In `viewportEl`'s `pointerdown` handler, record `onSpot: Boolean(getSpotActive && getSpotActive() && ev.target && ev.target.closest && ev.target.closest('.spot-layer'))` on the pointer entry in `pointers`.
- In `pointermove`, when `pointers.size === 1` and `!pinching`: if `p.onSpot` is true, return early without starting a single-pointer pan or setting `suppressNextClick = true`.
- When `pointers.size === 1` and `!p.onSpot` (including dragging on the viewport background outside the mockup frame while spot mode is active), single-pointer pan continues to work as today and sets `suppressNextClick = true`.
- When a second pointer arrives (`pointers.size === 2`), two-finger pinch/pan still activates even if one or both pointers started on `.spot-layer`, sets `suppressNextClick = true`, and captures both pointers (which cancels any in-progress rectangle drag on `.spot-layer`).
- Wheel zoom, zoom buttons, keyboard zoom, and `dblclick` suppression in spot mode remain unchanged.
- Update `spotHint(placed)`:
  - When `!placed`: `(isCoarse() ? 'Tap' : 'Click') + ' or drag to mark a spot or area'`
  - When `placed`: `(isCoarse() ? 'Tap' : 'Click') + ' or drag to move the selection'`

### 3. Selection rectangle and overlay styling (`viewer/pages/thread.css`)

- Update `.spot-layer` to set `touch-action: none; user-select: none; -webkit-user-select: none;` so touch and mouse drags on both inline mockup cards and the full-size picture page draw rectangles without scrolling the page or selecting text. (When spot mode is inactive, `.spot-layer` has `hidden` / `display: none`, so normal thread scrolling is unaffected.)
- Add `.spot-rect[hidden] { display: none; }` alongside the existing hidden rules.
- Style `.spot-rect`:
  - `position: absolute; pointer-events: none; box-sizing: border-box;`
  - `border: calc(2px * var(--spot-inv-scale, 1)) solid #e5484d;`
  - `background: rgba(229, 72, 77, 0.14);`
  - `box-shadow: 0 0 0 calc(1px * var(--spot-inv-scale, 1)) rgba(255, 255, 255, 0.9);`
  - This matches `.spot-pin`'s red/white high-contrast palette and scales its stroke cleanly at any zoom level on the picture page (defaulting to `1` on inline cards).

### 4. Protocol and user guide updates

- `protocol/app/lead.md`: Update the spot-comment sentence under `## Mockups` to state that a spot comment starts `Comment on mockup`, with a file path and either a point (`x=..., y=...`) or a rectangle (`x=x1..x2, y=y1..y2`), and whatever the lead passes it on to keeps its location line verbatim.
- `protocol/app/designer.md`: Update the spot-comment sentence to state that a spot comment's `x` and `y` (either a point `x=..., y=...` or a rectangle `x=x1..x2, y=y1..y2`) are in the mockup's own pixels from its top-left, and to render the file to see what sits at that point or inside that rectangle before changing it.
- `docs/guide/asides-diagrams-mockups.md`: Update "Can I see a screen before it is built?" to note that you can click a spot or drag a rectangle on a mockup to comment on a point or area, and verify all `Source:` line references in that section still point at the right lines. Check `docs/guide/README.md` and update only if needed.

### 5. Browser tests (`viewer/test/app-spot-comment.spec.js`, `viewer/test/app-picture-zoom.spec.js`)

Both specs already run in both Chromium and Firefox via `viewer/test/firefox-specs.js`.
- In `viewer/test/app-spot-comment.spec.js`:
  - Keep all existing single-click point tests passing unchanged.
  - Add tests covering:
    - Dragging a rectangle on an inline mockup card (both top-left-to-bottom-right and reverse bottom-right-to-top-left) renders `.spot-rect`, hides `.spot-pin`, and sends `at x=<x1>..<x2>, y=<y1>..<y2>: <comment>` with normalized, clamped coordinates.
    - Dragging past the edge of the mockup clamps to `0..width-1` and `0..height-1`.
    - Dragging less than 6 px places a single dot (`.spot-pin`) and sends a point comment.
    - Dragging out and back to the same starting mockup pixel places a dot rather than a zero-area rectangle.
    - Switching between dot and rectangle (click after drag, drag after click) replaces the selection while preserving typed comment text.
    - Dragging a rectangle on the full-size picture page sends the expected rectangle comment.
- In `viewer/test/app-picture-zoom.spec.js`:
  - Update the spot-mode hint assertions to the new hint strings.
  - Update the spot-mode drag test: dragging on the mockup in spot mode draws a rectangle without panning the viewport (including when zoomed in and on both desktop mouse and phone touch); dragging on the viewport background outside the mockup frame still pans without placing a dot or rectangle; two-finger pinch in spot mode still zooms and cancels any in-progress drag without placing a mark; Cancel discards the rectangle; double-click still does not zoom.

### 6. Non-goals

- Freehand drawing, arrows, circles, or multiple simultaneous selections in one comment.
- Spot or rectangle comments on graphs, forms, or screenshots.
- Resizing or moving an existing rectangle by dragging its corners/edges (a new drag simply draws a replacement rectangle).

### 7. Validation commands

```bash
npx --prefix viewer playwright test viewer/test/app-spot-comment.spec.js viewer/test/app-picture-zoom.spec.js
```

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

- 2026-12-01: IDEA.md confirmed in thorough mode. Checked `session leads` after creating PLAN.md: no overlapping threads.
- 2026-12-01: Q1 settled by user (drag draws a rectangle in spot mode). Checked `session leads` before setting `ready-for-review`: no overlapping threads.

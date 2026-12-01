---
slug: mockup-rect-comment
status: implementing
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
| 8 | Add Space+left-drag and middle-button drag panning on desktop in `picture-viewport.js` while spot mode is active. | Gives zoomed-in desktop users a way to pan when the mockup fills the viewport without cancelling spot mode and losing their draft. | review-round-1 |
| 9 | Keep inline mockup cards scrollable and pinch-zoomable on phones: touch/pen drag-select is enabled only on the full-size picture page, while mouse drag-select works on both inline cards and the full-size page (inline touch/pen tap still places a dot). | Tall phone mockups in the thread would trap scrolling if inline `.spot-layer` used `touch-action: none`, and `touch-action: manipulation` governs both touch and pen on touch-screen devices. | user |

## Spec

```mermaid
flowchart TD
  Start["Spot-comment mode active"] --> Down["Pointer down on .spot-layer"]
  Down --> CanStart{"canStart() ok and not pending?"}
  CanStart -->|No| Ignore["Ignore (viewport pans or pinches)"]
  CanStart -->|Yes| Allow{"Mouse or full-size page (touchDrag)?"}
  Allow -->|No - inline touch/pen| InlineMove{"Moved >= 6 px or cancelled?"}
  InlineMove -->|Yes| Scroll["Native scroll / pinch; keep prior selection"]
  InlineMove -->|No - tap| Point["Store point (x, y) & show .spot-pin"]
  Allow -->|Yes| Capture["Capture pointer on .spot-layer"]
  Capture --> Cancel{"2nd pointer / pinch / redraw / cancel?"}
  Cancel -->|Yes| Restore["Cancel drag; restore prior selection"]
  Cancel -->|No| Up{"Release displacement >= 6 px?"}
  Up -->|No| Point
  Up -->|Yes| Area{"x1 == x2 and y1 == y2?"}
  Area -->|Yes| Point
  Area -->|No| Rect["Store rect (x1..x2, y1..y2) & show .spot-rect"]
  Point --> Send["Send point comment"]
  Rect --> SendRect["Send rectangle comment"]
```

### 1. Shared spot-comment click-and-drag control (`viewer/pages/diagram.js`)

- **Options:** Extend `WCDiagram.spot(host, after, spec, opts)` with two optional fields:
  - `touchDrag` (boolean, default `false`): when `true` (used by `picture.js`), all pointer types (mouse, touch, pen) draw a rectangle; when `false` (inline cards in `thread.js`), only mouse drags draw a rectangle while touch/pen taps (`< 6 px`) place a dot and touch/pen drags leave native scrolling and pinch zoom alone.
  - `canStart()` (function, optional): when present and returning `false`, `layer` ignores `pointerdown` (used by `picture.js` to prevent starting a spot drag during an active viewport pointer, pinch, or Space-pan).
- **Draft state:** Each draft in `drafts` (keyed by `opts.key`) stores `selection`: `null`, `{ kind: 'point', x, y }`, or `{ kind: 'rect', x1, y1, x2, y2 }`, along with `active`, `text`, `pending`, `error`, `paint`, and `cancelDrag` (a cleanup hook for whichever `.spot-layer` currently holds an in-progress drag).
- **DOM elements inside `.spot-layer`:** Keep `.spot-pin` for point selections and add `.spot-rect` (`div.spot-rect`, initially `hidden`) for rectangle selections.
- **Coordinate mapping:** Convert `(clientX, clientY)` to integer mockup pixels using `layer.getBoundingClientRect()` with independent `sx = r.width / spec.width` and `sy = r.height / spec.height` (ignoring input if `!(sx > 0 && sy > 0)`), rounded with `Math.round` and clamped to `[0, spec.width - 1]` and `[0, spec.height - 1]`.
- **Pointer gesture handling on `layer` (no `window` listeners, replacing `layer`'s `click` listener):**
  - If `WCDiagram.spot(...)` rebinds an existing draft `d` on a card redraw, first invoke `if (d.cancelDrag) d.cancelDrag()` so any detached overlay cancels its in-progress drag and leaves `d.selection` and `d.text` intact.
  - On `layer` `pointerdown`:
    - Ignore if `!d || !d.active || d.pending || !layer.isConnected`.
    - Ignore non-primary mouse buttons (`ev.pointerType === 'mouse' && ev.button !== 0`).
    - If `opts.canStart && !opts.canStart()`, return without starting a drag or capturing the pointer.
    - If `drag` is already active on `layer` from another `pointerId`, cancel `drag` (multi-touch takes over) and return.
    - Compute `(startX, startY)` from `(ev.clientX, ev.clientY)` (if `sx/sy` invalid, return).
    - Determine `allowDrag = ev.pointerType === 'mouse' || !!opts.touchDrag`.
    - Record `drag = { id: ev.pointerId, startClientX: ev.clientX, startClientY: ev.clientY, startX, startY, allowDrag, moved: false, rect: null }` and set `d.cancelDrag = cancelDrag`.
    - Only when `allowDrag` is true, capture the pointer on `layer` immediately (`try { layer.setPointerCapture(ev.pointerId); } catch {}`). When `allowDrag` is false (touch/pen on inline card), do not capture so browser scrolling and native pinch-zoom work normally.
  - On `layer` `pointermove`:
    - Ignore if `!drag || ev.pointerId !== drag.id || !layer.isConnected`.
    - If `!drag.allowDrag`: if `Math.hypot(ev.clientX - drag.startClientX, ev.clientY - drag.startClientY) >= 6`, cancel `drag` (user is scrolling, not tapping) and return.
    - If `ev.pointerType === 'mouse' && (ev.buttons & 1) === 0`, cancel `drag` and repaint `d.selection`.
    - If `!drag.moved` and `Math.hypot(ev.clientX - drag.startClientX, ev.clientY - drag.startClientY) >= 6`, set `drag.moved = true`.
    - When `drag.moved` is true: compute current clamped `(curX, curY)`, normalize to `x1 = Math.min(drag.startX, curX)`, `y1 = Math.min(drag.startY, curY)`, `x2 = Math.max(drag.startX, curX)`, `y2 = Math.max(drag.startY, curY)`, store `drag.rect = { kind: 'rect', x1, y1, x2, y2 }`, and repaint the live preview (showing `.spot-rect` and hiding `.spot-pin`).
  - On `layer` `pointercancel` or `lostpointercapture` (when `drag && ev.pointerId === drag.id`): cancel `drag` and repaint `d.selection` unchanged. (When `picture-viewport.js` starts a two-finger pinch, capturing both pointers on `viewportEl` fires `lostpointercapture` on `layer`, immediately cancelling the preview.)
  - On `layer` `pointerup` (when `drag && ev.pointerId === drag.id`):
    - Snapshot `const cur = drag`, clear `drag = null` and `d.cancelDrag = null`, and release pointer capture if still held (`try { if (layer.hasPointerCapture(ev.pointerId)) layer.releasePointerCapture(ev.pointerId); } catch {}`).
    - If `!layer.isConnected` or `opts.canPlace && !opts.canPlace()`, repaint `d.selection` unchanged and return.
    - Compute `isDrag = cur.moved || Math.hypot(ev.clientX - cur.startClientX, ev.clientY - cur.startClientY) >= 6`.
    - If `!cur.allowDrag`: if `isDrag`, do nothing (keep `d.selection` unchanged); otherwise compute clamped `(x, y)` at `(ev.clientX, ev.clientY)` and store `{ kind: 'point', x, y }`.
    - Else if `isDrag`: compute final clamped, normalized `(x1, y1, x2, y2)` from `(cur.startX, cur.startY)` and release `(curX, curY)`. If `x1 === x2 && y1 === y2`, store `{ kind: 'point', x: x1, y: y1 }`; otherwise store `{ kind: 'rect', x1, y1, x2, y2 }`.
    - Else: compute clamped `(x, y)` at `(ev.clientX, ev.clientY)` and store `{ kind: 'point', x, y }`.
    - Clear `d.error = ''` and call `d.paint()`.
  - `discard()` calls `cancelDrag()` before deleting the draft and repainting.
  - `send` click handler calls `if (d && d.cancelDrag) d.cancelDrag()` before checking `d.selection` and submitting, so no outstanding drag preview can race with submission.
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
- **Labels and hints:**
  - Inline `.spot-hint`: when `!opts.touchDrag && window.matchMedia && window.matchMedia('(pointer: coarse)').matches`, `'Tap the mockup to mark a spot (open full size to drag an area).'`; otherwise `'Click or drag on the mockup to mark a spot or area.'`.
  - Textarea placeholder / `aria-label`: `'Your comment on this spot or area'` / `'Comment on this spot or area'`.

### 2. Full-size picture viewport cooperation (`viewer/pages/picture-viewport.js`, `viewer/pages/picture.js`)

- Track `spaceHeld` via `window` `keydown`, `keyup`, and `blur` (cleaned up in `destroy()`):
  - On `keydown` with `ev.code === 'Space'` (and no meta/ctrl/alt): if focus is NOT inside `INPUT`/`TEXTAREA`/`SELECT`/`contentEditable`, call `ev.preventDefault()` (so a focused button such as "Cancel spot comment" does not activate on Space) and set `spaceHeld = true`.
  - On `keyup` with `ev.code === 'Space'`: if `spaceHeld`, call `ev.preventDefault()` and set `spaceHeld = false` **regardless of current focus** (so moving focus into the textarea while holding Space never leaves `spaceHeld` stuck).
  - On `window` `blur`: set `spaceHeld = false`.
- Expose `canStartSpot()` (returns `pointers.size === 0 && !pinching && !spaceHeld`) on the viewport controller.
- In `picture.js`, pass `touchDrag: true` and `canStart: () => viewport.canStartSpot()` into `WCDiagram.spot`.
- In `viewportEl`'s `pointerdown`:
  - Accept primary mouse button (`ev.button === 0`), middle mouse button (`ev.button === 1`), or touch/pen. For middle mouse button (`ev.pointerType === 'mouse' && ev.button === 1`), call `ev.preventDefault()` (and prevent default on `mousedown` button `1` / `auxclick` button `1` on `viewportEl`) to suppress browser autoscroll/paste.
  - Record `button: ev.button` and `onSpot: Boolean(getSpotActive && getSpotActive() && ev.target && ev.target.closest && ev.target.closest('.spot-layer') && !(ev.pointerType === 'mouse' && (ev.button === 1 || spaceHeld)))` on the pointer entry in `pointers`.
  - When `pointers.size === 2`, enter `pinching = true`, set `suppressNextClick = true`, `basePinch()`, and capture both `pinchIds` on `viewportEl` (stealing capture from `.spot-layer` and firing `lostpointercapture` to cancel any in-progress rectangle preview in either finger order).
- In `viewportEl`'s `pointermove`:
  - For mouse pointers, check `(ev.buttons & (p.button === 1 ? 4 : 1)) === 0` before ending.
  - When `pointers.size === 1` and `!pinching`: if `p.onSpot` is true, return early without starting a single-pointer pan or setting `suppressNextClick = true`.
  - When `pointers.size === 1` and `!p.onSpot` (dragging outside the mockup frame, middle-button dragging, or Space+left-dragging), single-pointer pan continues to work as today and sets `suppressNextClick = true`.
- Wheel zoom, zoom buttons, keyboard zoom, and `dblclick` suppression in spot mode remain unchanged.
- Update `spotHint(placed)`:
  - When `!placed`: `(isCoarse() ? 'Tap' : 'Click') + ' or drag to mark a spot or area'`
  - When `placed`: `(isCoarse() ? 'Tap' : 'Click') + ' or drag to move the selection'`

### 3. Selection rectangle and overlay styling (`viewer/pages/thread.css`, `viewer/pages/picture.css`)

- In `viewer/pages/thread.css`:
  - Keep `touch-action: manipulation` on `.spot-layer` so inline mockup cards on phones remain scrollable and natively pinch-zoomable; add `user-select: none; -webkit-user-select: none;`.
  - Add `.spot-rect[hidden] { display: none; }` alongside the existing hidden rules.
  - Style `.spot-rect`:
    - `position: absolute; pointer-events: none; box-sizing: border-box;`
    - `border: calc(2px * var(--spot-inv-scale, 1)) solid #e5484d;`
    - `background: rgba(229, 72, 77, 0.14);`
    - `box-shadow: 0 0 0 calc(1px * var(--spot-inv-scale, 1)) rgba(255, 255, 255, 0.9);`
- In `viewer/pages/picture.css`:
  - Add `.picture-viewport .spot-layer { touch-action: none; }` so touch/pen drag-select works on the full-size picture page (where `.picture-viewport` already owns `touch-action: none` and handles two-finger pinch).

### 4. Protocol and user guide updates

- `protocol/app/lead.md`: Update the spot-comment sentence under `## Mockups` to state that a spot comment starts `Comment on mockup`, with a file path and either a point (`x=..., y=...`) or a rectangle (`x=x1..x2, y=y1..y2`), and whatever the lead passes it on to keeps its location line verbatim.
- `protocol/app/designer.md`: Update the spot-comment sentence to state that a spot comment's `x` and `y` (either a point `x=..., y=...` or a rectangle `x=x1..x2, y=y1..y2`) are in the mockup's own pixels from its top-left, and to render the file to see what sits at that point or inside that rectangle before changing it.
- `docs/guide/asides-diagrams-mockups.md`: Update "Can I see a screen before it is built?" (and "Where can I find pictures?" for full-size mockup spot-mode pan/zoom) to explain clicking/tapping a spot or dragging a rectangle on a mockup (on a phone, open full size to drag an area while inline cards stay scrollable), and how panning/zooming works on the full-size page in spot mode (pinch, scroll/buttons, background drag, or Space/middle-drag on desktop). Update all `Source:` line references in those sections.
- `docs/guide/README.md`: Verify the index entries under "Asides, diagrams and mockups" match the updated headings in `docs/guide/asides-diagrams-mockups.md` and update the index if any heading is added or renamed.

### 5. Browser tests (`viewer/test/app-spot-comment.spec.js`, `viewer/test/app-picture-zoom.spec.js`)

Both specs already run in both Chromium and Firefox via `viewer/test/firefox-specs.js`.
- In `viewer/test/app-spot-comment.spec.js`:
  - Keep existing point assertions intact. Update `the picture page sends the same format and shows Sent to the thread` (`app-spot-comment.spec.js:325`) so it pans before entering spot mode (or via Space/background drag) before clicking `(100, 200)` while preserving the exact `TEXT(100, 200, 'Move it')` assertion.
  - Add tests covering:
    - Mouse-dragging a rectangle on an inline mockup card (both top-left-to-bottom-right and reverse bottom-right-to-top-left) renders `.spot-rect`, hides `.spot-pin`, and sends `at x=<x1>..<x2>, y=<y1>..<y2>: <comment>` with normalized, clamped coordinates.
    - Dragging past the edge of the mockup clamps to `0..width-1` and `0..height-1`.
    - Dragging less than 6 px places a single dot (`.spot-pin`) and sends a point comment; releasing beyond 6 px without intermediate move events still creates a rectangle.
    - Dragging out and back to the same starting mockup pixel places a dot rather than a zero-area rectangle.
    - Switching between dot and rectangle (click after drag, drag after click) replaces the selection while preserving typed comment text.
    - A card redraw while a pointer drag is in progress cancels the drag cleanly without leaking listeners or losing the previously committed selection and draft text.
    - On an inline mockup card on a phone viewport, a touch tap places a dot while a touch drag (`>= 6 px`) starting on the active `.spot-layer` scrolls the thread (`scrollTop` changes) and does not draw a rectangle or overwrite an existing selection (and `.spot-layer` keeps `touch-action: manipulation`).
    - Dragging a rectangle on the full-size picture page sends the expected rectangle comment.
- In `viewer/test/app-picture-zoom.spec.js`:
  - Update the spot-mode hint assertions to the new hint strings.
  - Update the spot-mode drag test: dragging on the mockup in spot mode draws a rectangle without panning the viewport (including when zoomed in, on desktop mouse and phone touch using trusted touch gestures where supported); dragging on the viewport background outside the mockup frame, Space+left-drag (even while the "Cancel spot comment" button has focus), or middle-button drag on desktop still pans without placing a dot or rectangle or cancelling spot mode; two-finger pinch in spot mode (starting on the mockup OR starting on the viewport background with the second finger on the mockup) zooms and cancels any drag without placing a mark; Cancel discards the rectangle; double-click still does not zoom.

### 6. Non-goals

- Freehand drawing, arrows, circles, or multiple simultaneous selections in one comment.
- Spot or rectangle comments on graphs, forms, or screenshots.
- Resizing or moving an existing rectangle by dragging its corners/edges (a new drag simply draws a replacement rectangle).

### 7. Validation commands

```bash
npm --prefix viewer run test:browser -- app-spot-comment.spec.js app-picture-zoom.spec.js
node --test machine/test/name-guard.test.js
```

Protocol review check (`CONTRIBUTING.md:97`): confirm `protocol/app/lead.md` and `protocol/app/designer.md` agree on both `at x=<x>, y=<y>` and `at x=<x1>..<x2>, y=<y1>..<y2>` location lines and pass them verbatim.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---|---|
| 1 | Verify middle-button drag panning in spot mode on the full-size picture page pans cleanly in both Chromium and Firefox without triggering browser autoscroll or paste (`viewer/pages/picture-viewport.js`). | review-round-2 |

## Review Rounds

### Round 1 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | major | Inline mockup cards on phones trap scrolling if `.spot-layer` sets `touch-action: none` (`viewer/pages/thread.css:476`, `diagram.js:78-94`). | `user-decision` | Collin picked touch drag on full-size only (Decision 9); inline keeps `touch-action: manipulation` and mouse drag only (Spec §1, §3, §5). |
| intent | minor | Desktop loses drag-to-pan in spot mode when zoomed in and mockup fills viewport (`picture-viewport.js:73-78`). | `upheld` | Added Space+left-drag and middle-button drag panning in spot mode (Decision 8, Spec §2). |
| intent | minor | Temporary `window` listeners + delayed `setPointerCapture` is more complex than capturing on `layer` at `pointerdown`. | `upheld` | Simplified Spec §1 to `layer`-only pointer listeners with `setPointerCapture` on `pointerdown` and `lostpointercapture` cleanup. |
| intent | minor | Textarea placeholder and aria-label stay point-only (`diagram.js:119`). | `upheld` | Updated Spec §1 to use spot-or-area placeholder and aria-label. |
| intent | minor | Guide update covers only the mockup answer and not the picture-page pan/zoom behavior change (`CONTRIBUTING.md:44`). | `upheld` | Expanded Spec §4 to update `docs/guide/asides-diagrams-mockups.md` for both mockup comments and full-size spot-mode pan/zoom. |
| mechanics | blocking | Targeted Playwright command ran from repo root without viewer config (`PLAN.md:128`, `playwright.config.js:13`). | `upheld` | Fixed Spec §7 to `npm --prefix viewer run test:browser -- app-spot-comment.spec.js app-picture-zoom.spec.js`. |
| mechanics | blocking | "Keep existing point tests unchanged" conflicted with `app-spot-comment.spec.js:325` which drags in-frame to pan at 100% zoom before clicking. | `upheld` | Updated Spec §5 to adjust that test's pan setup while keeping the exact point-message assertion. |
| mechanics | major | Drag lacked teardown when a poll replaces/removes the inline card mid-drag (`thread.js:837`, `diagram.js:147`). | `upheld` | Added `d.cancelDrag` hook invoked on rebind, `isConnected` guards, `layer`-scoped listeners, and a mid-drag redraw test (Spec §1, §5). |
| mechanics | minor | Release handler did not check the 6px threshold itself if no qualifying move event was delivered. | `upheld` | Updated Spec §1 `pointerup` to check release displacement as well as `cur.moved`, plus test coverage in Spec §5. |
| mechanics | minor | Pinch starting on viewport background with 2nd finger on mockup could start a rectangle preview (`picture-viewport.js:155`). | `upheld` | Added `canStartSpot()` (`pointers.size === 0 && !pinching && !spaceHeld`) check on `layer` `pointerdown` (Spec §1, §2) and test coverage (Spec §5). |
| mechanics | minor | Shared `touch-action: none` disables native pinch zoom on inline mockups (`thread.css:476`). | `upheld` | Resolved by Decision 9: inline `.spot-layer` keeps `touch-action: manipulation`, preserving native scroll and pinch zoom. |
| mechanics | minor | Phone-drag acceptance check should use trusted touch drag where supported (`app-picture-zoom.spec.js:106,406`). | `upheld` | Added trusted touch drag requirement to Spec §5. |
| mechanics | minor | Validation omitted `node --test machine/test/name-guard.test.js` (`test-support/test-map.json:151`). | `upheld` | Added `node --test machine/test/name-guard.test.js` to Spec §7. |
| mechanics | minor | Spec made `docs/guide/README.md` update optional (`CONTRIBUTING.md:43`, `docs/guide/README.md:106`). | `upheld` | Made `docs/guide/README.md` verification/update explicit in Spec §4. |

### Round 2 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Inline phone touch behavior (Decision 9, Spec §1, §2, §3, §5): kept `touch-action: manipulation` on inline `.spot-layer` so phones keep scrolling and native pinch-zoom (tap places a dot; mouse drag draws a rectangle), and added `opts.touchDrag: true` + `.picture-viewport .spot-layer { touch-action: none; }` for full-size phone touch drag-select.
- Simplified `diagram.js` pointer handling (Spec §1): `layer`-only listeners with `setPointerCapture` on `pointerdown`, `lostpointercapture` cleanup, `d.cancelDrag` teardown on card redraw, and release-displacement threshold check in `pointerup`.
- Desktop pan escape in spot mode (Decision 8, Spec §2): added Space+left-drag and middle-button drag panning and `canStartSpot()` guard against background-started pinches.
- Updated textarea placeholder/aria-label, inline coarse-pointer hint, `docs/guide/` and `docs/guide/README.md` coverage, `app-spot-comment.spec.js:325` pan setup, trusted touch drag test, and Spec §7 validation commands (`npm --prefix viewer run test:browser -- ...` and `node --test machine/test/name-guard.test.js`).

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | minor | Space+drag did not call `preventDefault()` on Space, so releasing Space while "Cancel spot comment" has focus would exit spot mode (`picture.js:99`, `diagram.js:142-144`). | `upheld` | Updated Spec §2 to call `ev.preventDefault()` on Space `keydown`/`keyup` when not in an editable field, and added test coverage in Spec §5. |
| intent | minor | `allowDrag = ev.pointerType !== 'touch' \|\| !!opts.touchDrag` allowed pen drag on inline cards despite `touch-action: manipulation` (`thread.css:476`). | `upheld` | Changed Spec §1 to `allowDrag = ev.pointerType === 'mouse' \|\| !!opts.touchDrag` (mouse-only on inline cards; all pointers on full-size). |
| intent | minor | Check once built: middle-button drag panning should suppress browser autoscroll/paste (`picture-viewport.js:155-156`). | `check-once-built` | Added `preventDefault()` for middle-button `pointerdown`/`mousedown`/`auxclick` in Spec §2 and added Check Once Built #1. |
| mechanics | major | During a replacement drag, Send remains enabled and could submit previous coordinates (`diagram.js:165`). | `downgraded` | Downgraded to `minor` (`realism.md`): with pointer capture on `.spot-layer`, a single pointer cannot click Send mid-drag; requires simultaneous keyboard or second-finger activation. Still fixed in Spec §1 by calling `d.cancelDrag()` at the start of Send. |
| mechanics | minor | Space focus guard on `keyup` could leave `spaceHeld` stuck if focus moved into the textarea while Space was held. | `upheld` | Updated Spec §2 to clear `spaceHeld` on Space `keyup` regardless of focus. |
| mechanics | minor | Middle-drag move handler read `p.button` without `pointerdown` storing `button: ev.button` (`picture-viewport.js:159`). | `upheld` | Updated Spec §2 `pointerdown` to store `button: ev.button` on the pointer entry. |
| mechanics | minor | Inline phone touch test should observe actual page scroll from a touch drag starting on the active `.spot-layer`. | `upheld` | Updated Spec §5 to require asserting `scrollTop` changes on a touch drag starting on the active inline `.spot-layer`. |
| mechanics | minor | Spec §7 omitted the required review of rendered protocol text and lead-to-designer handoff (`CONTRIBUTING.md:97`). | `upheld` | Added protocol review check to Spec §7. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Implement rectangle drag-select in shared spot control, picture-viewport spot-mode cooperation (Space/middle-drag pan, `canStartSpot`, pinch takeover), and `.spot-rect` / `touch-action` CSS (Spec §1–§3) | `viewer/pages/diagram.js`, `viewer/pages/picture-viewport.js`, `viewer/pages/picture.js`, `viewer/pages/thread.css`, `viewer/pages/picture.css` | standard / gpt / gpt-6.1-terra | `wc-34fa8f0027c7-worker` | `node --check viewer/pages/diagram.js viewer/pages/picture-viewport.js viewer/pages/picture.js` | done |
| T2 | Update and expand Chromium+Firefox browser tests for rectangle drag-select, inline phone scroll vs tap, full-size touch drag, Space/middle-button pan, and pinch cancellation (Spec §5, Check Once Built #1) | `viewer/test/app-spot-comment.spec.js`, `viewer/test/app-picture-zoom.spec.js` | standard / gpt / gpt-6.1-terra | `wc-34fa8f0027c7-worker-2` | `npm --prefix viewer run test:browser -- app-spot-comment.spec.js app-picture-zoom.spec.js` | done |
| T3 | Update lead/designer protocol rules and user guide + README index with verified `Source:` citations (Spec §4) | `protocol/app/lead.md`, `protocol/app/designer.md`, `docs/guide/asides-diagrams-mockups.md`, `docs/guide/README.md` | standard / gpt / gpt-6.1-terra | `wc-34fa8f0027c7-worker-3` | `node --test machine/test/name-guard.test.js` + `Source:` line check + protocol handoff review | done |
| T4 | Add explicit top/bottom edge clamping assertions (`0` and `899`) and `bodies.length` poll to `app-spot-comment.spec.js:581-592` | `viewer/test/app-spot-comment.spec.js` | light / gpt / gpt-6-luna | `wc-34fa8f0027c7-worker-4` | `npm --prefix viewer run test:browser -- app-spot-comment.spec.js` | done |

## Log

- 2026-12-01: IDEA.md confirmed in thorough mode. Checked `session leads` after creating PLAN.md: no overlapping threads.
- 2026-12-01: Q1 settled by user (drag draws a rectangle in spot mode). Checked `session leads` before setting `ready-for-review`: no overlapping threads.
- 2026-12-01: Round 1 triaged (14 findings: 13 upheld, 1 user-decision). Applied 12 fixes and posted question card for inline phone touch drag behavior.
- 2026-12-01: Collin picked "Touch drag on full-size only" (Decision 9). Applied remaining Round 1 fixes and starting Round 2 review.
- 2026-12-01: Round 2 clean (0 upheld blocking/major; 1 downgraded major -> minor, 6 upheld minor, 1 check-once-built). Added Mermaid diagram, set `status: approved`. Ready check passed (`session list` ok, `project_tools.problems` empty, `codex/preflight.sh` fresh with 52h remaining).
- 2026-12-01 — Choice: T1, `viewer/pages/diagram.js`: Wrapped `setPointerCapture`/`releasePointerCapture` in try-catch and factored internal `point(ev)` and `rectangle(cur, p)` helpers.
- 2026-12-01 — T1 accepted (band: scout): Implemented rectangle drag-select, viewport Space/middle-drag/pinch cooperation, and overlay CSS; `node --check` and 1304 viewer Node tests passed.
- 2026-12-01 — T3 accepted (band: scout): Updated `protocol/app/lead.md`, `protocol/app/designer.md`, and `docs/guide/asides-diagrams-mockups.md` (with verified `Source:` lines and matching `docs/guide/README.md`); `machine/test/name-guard.test.js` passed (2/2).
- 2026-12-01 — Choice: T2, `viewer/test/app-spot-comment.spec.js`: Used CDP for trusted inline touch scroll in Chromium and skipped it in Firefox where CDP is unavailable.
- 2026-12-01 — Choice: T2, `viewer/test/app-picture-zoom.spec.js`: Used synthetic pointer events for Firefox touch drags and both pinch orders, matching existing helpers.
- 2026-12-01 — T2 accepted (band: scout): Added Chromium+Firefox browser tests covering Spec §5 and Check Once Built #1 (`128 passed, 2 skipped`); queued T4 to add explicit top/bottom edge clamping assertions.
- 2026-12-01 — T4 accepted (band: scout): Added explicit top/bottom edge clamping assertions (`0` and `899`) and `bodies.length` poll in `app-spot-comment.spec.js:581-594`; passed in Chromium and Firefox.

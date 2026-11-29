---
slug: artifact-zoom-pan
status: ready-for-review
created: 2026-11-29
---

# Zoom, pan, and center for artifact viewing

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all questions settled.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Keep inline thread artifact cards as non-zoomable scaled previews; put zoom, pan, and center on the full-size picture page. | Avoids scroll-hijacking and cramped touch gestures inside the scrolling chat feed; users tap "Open full size" to inspect closely. | defaulted |
| 2 | Zoom range supports fitting any mockup down to the viewport (floor `min(0.1, fitScale)`) and zooming in up to `4` (400%). | Lets wide desktop mockups fit completely on narrow phones and lets small phone mockups be inspected closely on large monitors. | defaulted |
| 3 | Standard desktop and touch gestures: mouse drag to pan, wheel/trackpad pinch to zoom around pointer, one-finger touch drag to pan, two-finger pinch to zoom around midpoint, plus toolbar buttons (`-`, zoom % / reset, `+`, Center/Fit) and keyboard shortcuts (`+`/`=`, `-`, `0`, `1`). | Matches standard canvas viewers and works without special modifier keys since mockups are static previews. | defaulted |
| 4 | Fix spot-comment coordinate conversion (`viewer/pages/diagram.js`) to divide by the actual rendered scale (`rect.width / spec.width`, `rect.height / spec.height`) instead of capping at `1`. | Current `Math.min(1, ...)` cap produces wrong coordinates whenever a mockup is zoomed above 100%. | defaulted |
| 5 | Keep PNG and HTML exports independent of the current zoom/pan viewport (always exporting full design dimensions). | Matches existing export contract and `picture-export.js` behavior. | defaulted |
| 6 | Scope: add zoom, pan, and center to mockups and screenshots (`view=image`) on the full-size picture page, plus a Center/Fit button in the graph viewer (`viewer/index.html`). Forms, plain HTML artifacts, and inline thread cards stay as they are. | User selected "Mockups, screenshots, and graph center". | user |
| 7 | Default opening view: fit to screen, centered (scaled down to fit with comfortable padding if larger than the viewport; centered at 100% if it already fits). | User selected "Fit to screen, centered". | user |
| 8 | Keep pan and zoom active while "Comment on a spot" is open: a quick tap/click (movement under drag threshold) places/moves the pin, while dragging or pinching pans and zooms. | User selected "Keep pan and zoom active". | user |
| 9 | Agreed mockups (v1): `docs/plans/artifact-zoom-pan/artifacts/mockup-desktop.html` (1280x800), `docs/plans/artifact-zoom-pan/artifacts/mockup-phone.html` (390x844), and `docs/plans/artifact-zoom-pan/artifacts/mockup-phone-spot.html` (390x844). | User agreed to all three mockups. | user |

## Spec

### Mockups

| Path | Screen / state | Size |
|------|----------------|------|
| `docs/plans/artifact-zoom-pan/artifacts/mockup-desktop.html` | Desktop picture page with toolbar and centered mockup canvas | 1280 x 800 |
| `docs/plans/artifact-zoom-pan/artifacts/mockup-phone.html` | Phone picture page with wide mockup fitted and centered | 390 x 844 |
| `docs/plans/artifact-zoom-pan/artifacts/mockup-phone-spot.html` | Phone picture page zoomed in during spot comment with composer below canvas | 390 x 844 |

### 1. Scope & Files

- **`viewer/pages/picture-viewport.js`** (new): Reusable zoom/pan/center viewport controller (`window.WCPictureViewport.attach(opts)`) for fixed-size visual content (mockups and screenshots) on the full-size picture page.
- **`viewer/pages/picture.html`**: Load `/wheelchair/assets/pages/picture-viewport.js` (deferred) before `picture.js`. Add a hidden toolbar container `<div id="picture-toolbar" class="picture-toolbar" hidden></div>` between the status notes and `#picture`.
- **`viewer/pages/picture.css`**: Layout and styling for `.picture-toolbar`, `.picture-zoom-controls`, `.picture-body.is-viewport`, `.picture-viewport`, `.picture-stage`, and `.spot-box` placement below `.picture-viewport`, matching the agreed mockups and using existing `app.css` theme tokens (`--bg`, `--surface`, `--line`, `--text`, `--dim`, `--accent`, etc.) so both light and dark themes work cleanly.
- **`viewer/pages/picture.js`**:
  - Mount `WCPictureViewport` for **mockups** (`card.format === 'mockup'` and `card.kind === 'image'` with `card.mockup`) and **screenshots** (`view=image` on `card.kind === 'image'`).
  - Pass `.picture-viewport` as the `after` argument to `WCDiagram.spot(wrap, viewportEl, ...)` so `.spot-box` renders below the canvas inside `#picture` (`.picture-body.is-viewport`) without scrolling or overlapping the mockup.
  - Keep **forms**, **plain HTML artifacts**, and **graphs/asides** rendering paths unchanged on `picture.js`.
  - Keep PNG and HTML downloads unchanged (always exporting full design dimensions regardless of zoom/pan).
- **`viewer/pages/diagram.js`**:
  - Fix `spot()` click-to-design coordinate conversion to use the actual rendered scale (`sx = r.width / spec.width`, `sy = r.height / spec.height`), removing `Math.min(1, ...)`.
  - Support optional `opts.canPlace` (`() => boolean`, checked at the start of the `.spot-layer` click handler; if false, ignore the click) and `opts.onToggle` (`(active: boolean) => void`, called when spot mode opens or closes via button, Cancel, or successful Send).
  - Keep `.spot-pin` visually readable across zoom levels by applying `transform: translate(-50%, -50%) scale(var(--spot-inv-scale, 1))` (where the viewport controller sets `--spot-inv-scale` on the stage to `1 / scale`, clamped so the pin stays within a comfortable on-screen size, e.g. `1 / scale` directly keeps a constant 16px visual pin on screen).
  - Inline thread mockup cards (`WCDiagram.mockup()` and `thread.js`) remain unchanged in layout and non-zoomable; `spot()` with no `canPlace`/`onToggle` behaves identically to today.
- **`viewer/index.html`**:
  - Add `<button id="zoom-center" title="Center graph">Center</button>` in `#controls` beside `#zoom-out` and `#zoom-in`.
  - Clicking `#zoom-center` calls `fitToView(); render();`.
  - Keyboard shortcut `0` (when focus is not inside `input`, `textarea`, `select`, or `[contenteditable]`) also calls `fitToView(); render();`.
- **`viewer/AGENTS.md`**: Add `pages/picture-viewport.js` to the file table (router upkeep per `CONTRIBUTING.md`).

### 2. Picture Viewport Behavior (`viewer/pages/picture-viewport.js`)

#### DOM Structure
When `WCPictureViewport.attach({ toolbarEl, bodyEl, contentEl, width, height, getSpotActive })` runs:
- `bodyEl` (`#picture`) gets class `is-viewport` (`display: flex; flex-direction: column; overflow: hidden;`).
- Creates `.picture-viewport` (`position: relative; flex: 1 1 auto; min-height: 0; overflow: hidden; touch-action: none; user-select: none; cursor: grab;`) and appends it to `bodyEl`.
- Creates `.picture-stage` (`position: absolute; top: 0; left: 0; transform-origin: 0 0; will-change: transform;`) inside `.picture-viewport`, and appends `contentEl` inside `.picture-stage`.
- For mockups, `contentEl` is `.picture-mockup-wrap` containing the sandboxed `iframe.picture-mockup` (`width: m.width + 'px'`, `height: m.height + 'px'`, `scrolling="no"`, `pointer-events: none` in CSS so gestures pass through to `.picture-viewport`).
- For screenshots, `contentEl` is `img.picture-shot` (`pointer-events: none; user-select: none; -webkit-user-drag: none`). Wait for `img.complete && img.naturalWidth > 0` (or `load` event) before computing initial fit, then set `img.style.width = naturalWidth + 'px'` and `img.style.height = naturalHeight + 'px'`. If `naturalWidth === 0` (broken image), do not throw; show the image element without NaN transforms.
- Expose live state on `.picture-viewport` via `data-zoom` (e.g. `"0.65"` or percentage) and `data-tx` / `data-ty` attributes (or a `getState()` handle) so tests and assistive UI can observe zoom/pan deterministically without fragile matrix parsing.

#### Transform Math, Bounds & Initial Open
- Let `vpW = viewportEl.clientWidth`, `vpH = viewportEl.clientHeight`.
- Let `contentW`, `contentH` be the content's unscaled layout box (`contentEl.offsetWidth || width`, `contentEl.offsetHeight || height` — for a mockup with a 1px border on `.picture-mockup`, `offsetWidth` is `m.width + 2`, `offsetHeight` is `m.height + 2`, keeping centering pixel-accurate).
- Viewport padding: `PAD = vpW <= 600 ? 8 : 16`.
- `fitScale()`:
  - If `vpW <= 0 || vpH <= 0 || contentW <= 0 || contentH <= 0`, return `1`.
  - `availW = Math.max(1, vpW - 2 * PAD)`, `availH = Math.max(1, vpH - 2 * PAD)`.
  - `return Math.min(1, availW / contentW, availH / contentH)`.
- Scale limits:
  - `minScale() = Math.min(0.1, fitScale())` (always allows fitting even very wide mockups on narrow phones).
  - `maxScale = 4` (400%).
- `centerAt(targetScale)`:
  - `scale = clamp(targetScale, minScale(), maxScale)`.
  - `tx = (vpW - contentW * scale) / 2`.
  - `ty = (vpH - contentH * scale) / 2`.
  - Apply transform `translate(${tx}px, ${ty}px) scale(${scale})` on `.picture-stage` and set `--spot-inv-scale: ${1 / scale}` on `.picture-stage`.
- **Initial open**: call `centerAt(fitScale())` and mark `isFitted = true`.
- **Viewport resize (`ResizeObserver` on `.picture-viewport`)**:
  - Track previous `(prevW, prevH)`.
  - If `isFitted` is true (user has not manually zoomed/panned since initial load or last Center/Fit), re-run `centerAt(fitScale())` so opening/closing `.spot-box` or rotating a phone keeps the mockup cleanly fitted and centered.
  - If `isFitted` is false (user has zoomed/panned manually), keep the content point that was at the previous viewport center `(prevW / 2, prevH / 2)` at the new viewport center `(vpW / 2, vpH / 2)` without changing `scale`: `tx += (vpW - prevW) / 2; ty += (vpH - prevH) / 2;` (then re-clamp pan).
- **Pan clamping**:
  - Never allow the user to pan the content completely off-screen. Keep at least `MARGIN = 48` px (or half the scaled content dimension if smaller) of the content overlapping the viewport on each axis:
    - `minTx = Math.min(MARGIN - contentW * scale, (vpW - contentW * scale) / 2)` ... specifically:
    - `keepX = Math.min(48, contentW * scale / 2)`, `tx = clamp(tx, keepX - contentW * scale, vpW - keepX)`.
    - `keepY = Math.min(48, contentH * scale / 2)`, `ty = clamp(ty, keepY - contentH * scale, vpH - keepY)`.
  - Note: when `centerAt` runs, `(vpW - contentW * scale) / 2` always satisfies these bounds when `vpW >= 2 * keepX` (and `centerAt` applies the same clamp only if needed, or sets exact center directly so centered views are always centered).

#### Toolbar Controls (`.picture-toolbar`)
Rendered inside `#picture-toolbar` (`hidden = false`) for mockups and screenshots:
- Left: `<span class="picture-hint">` — default text `"Drag to pan · wheel or pinch to zoom"`; updated via `setHint(text)` to `"Tap the picture to place or move the pin"` when spot-comment mode is active.
- Right: `<div class="picture-zoom-controls" role="group" aria-label="Zoom controls">` with four buttons:
  1. `−` (`data-action="zoom-out"`, `aria-label="Zoom out"`): zooms by `1 / 1.25` around viewport center; `disabled` when `scale <= minScale() + 0.001`.
  2. `<Math.round(scale * 100)>%` (`data-action="zoom-reset"`, `aria-label="Reset zoom"`): when `Math.abs(scale - 1) > 0.01`, calls `centerAt(1)` (`isFitted = false`); when already at ~100% and `fitScale() < 0.99`, calls `centerAt(fitScale())` (`isFitted = true`); otherwise calls `centerAt(1)` (`isFitted = true` if `fitScale() >= 0.99`).
  3. `+` (`data-action="zoom-in"`, `aria-label="Zoom in"`): zooms by `1.25` around viewport center; `disabled` when `scale >= maxScale - 0.001`.
  4. `Center / Fit` (`data-action="zoom-fit"`): calls `centerAt(fitScale())` and sets `isFitted = true`.
- Touch targets: on screens `<= 600px`, control buttons have `min-height: 44px; min-width: 44px;` (matching `mockup-phone.html`).

#### Gestures & Keyboard Shortcuts
- **Zoom around anchor `(clientX, clientY)`**:
  - Convert to viewport-local `(px, py) = (clientX - rect.left, clientY - rect.top)`.
  - `nextScale = clamp(scale * factor, minScale(), maxScale)`.
  - `tx = px - (px - tx) * (nextScale / scale)`, `ty = py - (py - ty) * (nextScale / scale)`, `scale = nextScale`, `isFitted = false`, then clamp pan and render.
- **Mouse wheel / trackpad pinch**:
  - `wheel` listener on `.picture-viewport` (`{ passive: false }`): `ev.preventDefault()`.
  - `delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaMode === 2 ? ev.deltaY * viewportEl.clientHeight : ev.deltaY`.
  - `factor = Math.exp(-delta * (ev.ctrlKey ? 0.01 : 0.0025))` clamped to `[0.5, 2.0]`.
  - Zoom around `(ev.clientX, ev.clientY)`.
- **Pointer drag (mouse + single-finger touch) and two-finger touch pinch**:
  - Maintain `activePointers = new Map()` (`pointerId -> { x, y, startX, startY }`).
  - On `pointerdown`: ignore non-primary mouse buttons (`ev.pointerType === 'mouse' && ev.button !== 0`). Record pointer; call `viewportEl.setPointerCapture(ev.pointerId)` (wrapped in try/catch for synthetic events). Reset `dragMoved = false` when `activePointers.size === 1`; if `activePointers.size === 2`, enter pinch mode (`pinching = true`, `suppressClickUntil = ...`, record initial midpoint & distance).
  - On `pointermove`:
    - If `activePointers.size === 1` and not pinching: compute `dx = ev.clientX - p.x`, `dy = ev.clientY - p.y`, total travel `Math.hypot(ev.clientX - p.startX, ev.clientY - p.startY)`. Once total travel `>= 6` px, set `dragMoved = true`, add `.is-panning` class (`cursor: grabbing`), set `isFitted = false`, update `tx += dx`, `ty += dy`, clamp pan and render. Update `p.x`, `p.y`.
    - If `activePointers.size === 2`: compute new midpoint `(mx, my)` and distance `dist` between the two pointers. If `prevDist > 0 && dist > 0`, apply scale `dist / prevDist` anchored at `prevMid` AND translate by `(mx - prevMid.x, my - prevMid.y)`, set `isFitted = false`, clamp pan and render. Update `prevMid` and `prevDist`.
  - On `pointerup` / `pointercancel`:
    - If `dragMoved` or `pinching`, mark `suppressNextClick = true` (cleared on next microtask/click or after 300ms so a pan/pinch never triggers a spot-comment tap, while a subsequent real click always works).
    - Remove pointer from `activePointers`. If `activePointers.size === 1` after a pinch, update the remaining pointer's `x, y, startX, startY` to its current position and keep `pinching = true` until all fingers lift (so lifting one finger mid-pinch never jumps the canvas or triggers a tap). When `activePointers.size === 0`, reset `pinching = false`, `dragMoved = false`, remove `.is-panning`.
- **Double-click**:
  - On `dblclick` inside `.picture-viewport`: if `getSpotActive && getSpotActive()` is true, do nothing (prevent accidental zoom while rapidly tapping spot coordinates). Otherwise, if `Math.abs(scale - fitScale()) < 0.02`, zoom to `Math.min(maxScale, Math.max(1, fitScale() * 2))` around `(ev.clientX, ev.clientY)`; else `centerAt(fitScale())` (`isFitted = true`).
- **Keyboard shortcuts**:
  - `keydown` on `window`: ignore when `ev.metaKey || ev.ctrlKey || ev.altKey` or when `ev.target` is `input`, `textarea`, `select`, or `isContentEditable`.
  - `+` or `=`: zoom in (`1.25`) around viewport center.
  - `-` or `_`: zoom out (`1 / 1.25`) around viewport center.
  - `0`: `centerAt(fitScale())` (`isFitted = true`).
  - `1`: `centerAt(1)` (`isFitted = false`).

### 3. Spot Comments at Any Zoom Level (`viewer/pages/diagram.js` + `viewer/pages/picture.js`)

- In `viewer/pages/diagram.js`:
  - In `spot()`'s `layer` click handler:
    - If `opts.canPlace && !opts.canPlace()`, return immediately.
    - Replace `const s = Math.min(1, r.width / spec.width);` with:
      ```js
      const sx = r.width / spec.width;
      const sy = r.height / spec.height;
      if (!(sx > 0 && sy > 0)) return;
      ```
    - Compute `d.x = clamp((ev.clientX - r.left) / sx, spec.width)` and `d.y = clamp((ev.clientY - r.top) / sy, spec.height)`.
  - Call `opts.onToggle && opts.onToggle(true)` when entering spot mode, and `opts.onToggle && opts.onToggle(false)` on Cancel or successful Send.
  - In `viewer/pages/thread.css` (where `.spot-pin` lives), update `.spot-pin` transform to `transform: translate(-50%, -50%) scale(var(--spot-inv-scale, 1));` (currently `translate(-50%, -50%)`), so inline thread cards keep `--spot-inv-scale: 1` (unchanged) and zoomed picture-page mockups keep the pin crisp and constant-size on screen.
- In `viewer/pages/picture.js`:
  - Pass `viewport.viewportEl` as `after` to `WCDiagram.spot(wrap, viewport.viewportEl, ...)`, `canPlace: () => !viewport.consumeSuppressedClick()`, and `onToggle: (active) => { spotActive = active; viewport.setHint(active ? 'Tap the picture to place or move the pin' : 'Drag to pan · wheel or pinch to zoom'); btn.classList.toggle('active', active); }`.
  - When `spot-box` opens below `.picture-viewport`, the flex layout shrinks `.picture-viewport` cleanly above `.spot-box`, keeping `.spot-box` fully visible inside `#picture` on both desktop and phone without obscuring the mockup or colliding with the toolbar.

### 4. Graph Viewer Center Button (`viewer/index.html`)

- Add `<button id="zoom-center" title="Center graph">Center</button>` in `#controls` right after `#zoom-in` (or between `#zoom-out` and `#zoom-in` — placing it right after `#zoom-in` matches the mockup toolbar order `−`, `+`, `Center`).
- Click handler: `fitToView(); render();`.
- `keydown` listener (ignoring inputs/textareas/selects/contenteditable and modifier keys): pressing `0` calls `fitToView(); render();`.

### 5. Existing Tests & New Tests

- **New spec `viewer/test/app-picture-zoom.spec.js`** (added to **`viewer/test/firefox-specs.js`** per `CONTRIBUTING.md` because it tests drawing, touch, pixels, and scroll/pan):
  1. Mockup opens fitted to viewport and centered on both phone (`390x844`) and desktop (`1280x800`), with zoom readout showing the fitted percentage; `Center / Fit` restores fitted centered state after zooming and panning.
  2. Zoom buttons (`+`, `−`, `%` reset/toggle to 100% and back to Fit), mouse wheel anchored zoom, mouse drag pan (and pan clamping so the mockup cannot be lost off-screen), double-click zoom toggle, and keyboard shortcuts (`+`, `-`, `0`, `1`).
  3. Touch gestures: single-finger drag pan and two-finger pinch-to-zoom (synthetic PointerEvent sequence with two touch pointers) zoom around the pinch midpoint without jumping when one finger lifts.
  4. Spot comment while zoomed in (`> 100%`, e.g. 200%) and zoomed out (`< 100%`): dragging pans without placing a pin; tapping places the pin and sends accurate design `(x, y)` coordinates (proving the removed `Math.min(1, ...)` cap works above 100%); double-click does not zoom while spot mode is active.
  5. Screenshot (`view=image`): opens fitted and centered, zooms to 100% and beyond, pans, and centers; Download link remains the original file.
  6. Graph viewer (`viewer/index.html`, opened directly and via picture page iframe): clicking `#zoom-center` (or pressing `0`) after panning and zooming re-centers the graph at `k = 1`.
  7. Forms and plain HTML artifacts on the picture page do NOT show `#picture-toolbar` and continue to render as before.
- **Update existing specs whose assertions encoded the old un-zoomed initial layout**:
  - `viewer/test/app-screenshot-view.spec.js`: update the wide-screenshot test to verify it opens fitted and centered inside `.picture-viewport`, switches to `1200px` (100%) when clicking the zoom `%` button, and keeps the working Download link.
  - `viewer/test/app-spot-comment.spec.js`: update the picture-page tests (`a tall picture mockup keeps the pin and comment controls visible without scrolling`, `on the picture page, a tap on the right of a wide mockup keeps the pin in view`, and `the picture page sends the same format and shows Sent to the thread`) for the new fitted-open viewport and pan behavior (e.g. clicking at scaled coordinates or at 100%, and panning instead of `scrollLeft` on the wide mockup).

### 6. Validation Commands

Targeted commands per Spec item (full-suite run is performed before push per root `AGENTS.md`):

- Viewport zoom/pan/center, touch, spot comments at zoom, screenshots, and graph center (Chromium + Firefox):
  ```bash
  npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js
  ```
- Updated spot-comment and screenshot specs (Chromium + Firefox):
  ```bash
  npm --prefix viewer run test:browser -- test/app-spot-comment.spec.js test/app-screenshot-view.spec.js
  ```
- Regression checks for inline mockups, picture routing, and PNG/HTML exports (Chromium + Firefox where listed):
  ```bash
  npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-pictures.spec.js test/app-picture-download.spec.js test/app-mockup-png.spec.js
  ```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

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

- 2026-11-29: Created PLAN.md after IDEA.md confirmation and mapper completion (`a1634628`).
- 2026-11-29: All planning questions and mockup agreement settled; moved PLAN.md to `ready-for-review`.

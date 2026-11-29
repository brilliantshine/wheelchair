---
slug: artifact-zoom-pan
status: verifying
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

### Flow

```mermaid
flowchart TD
  Open["Open full-size picture page"] --> Route{"Artifact type?"}
  Route -->|"view=image (screenshot)"| VP["Mount WCPictureViewport + toolbar"]
  Route -->|"mockup card or image.mockup"| VPM["Mount WCPictureViewport + toolbar + WCDiagram.spot"]
  Route -->|"graph or aside"| Graph["Graph iframe (viewer/index.html with Center button)"]
  Route -->|"form or plain HTML"| Legacy["Existing layout (no zoom toolbar)"]

  VP --> Fit["Open fitted and centered"]
  VPM --> Fit
  Fit --> Input{"User input"}
  Input -->|"Drag >= 6px or 2-finger pinch"| PanZoom["Capture pointer, update tx/ty/scale, clamp once, suppress click"]
  Input -->|"Wheel, toolbar buttons, +, -, 0, 1"| PanZoom
  Input -->|"Stationary tap (< 6px) in spot mode"| Spot["Convert via actual scale (r.width/spec.width), place pin, keep composer below canvas"]
```

### Mockups

| Path | Screen / state | Size |
|------|----------------|------|
| `docs/plans/artifact-zoom-pan/artifacts/mockup-desktop.html` | Desktop picture page with toolbar and centered mockup canvas | 1280 x 800 |
| `docs/plans/artifact-zoom-pan/artifacts/mockup-phone.html` | Phone picture page with wide mockup fitted and centered | 390 x 844 |
| `docs/plans/artifact-zoom-pan/artifacts/mockup-phone-spot.html` | Phone picture page zoomed in during spot comment with composer below canvas | 390 x 844 |

### 1. Scope & Files

- **`viewer/pages/picture-viewport.js`** (new): Reusable zoom/pan/center viewport controller (`window.WCPictureViewport.attach(opts)`) for fixed-size visual content (mockups and screenshots) on the full-size picture page.
- **`viewer/pages/picture.html`**: Load `/wheelchair/assets/pages/picture-viewport.js` (deferred) before `picture.js`. Add a hidden toolbar container `<div id="picture-toolbar" class="picture-toolbar" hidden></div>` between the status notes (`#message`) and `#picture`.
- **`viewer/pages/picture.css`**:
  - Layout and styling for `.picture-toolbar`, `.picture-zoom-controls`, `.picture-body.is-viewport`, `.picture-viewport`, `.picture-stage`, and `.picture-body.is-viewport > .spot-box`, matching the agreed mockups and using the real `viewer/pages/app.css` theme tokens (`--bg`, `--panel`, `--panel-2`, `--figure`, `--line`, `--line-2`, `--ink`, `--ink-2`, `--dim`, `--accent`, `--accent-soft`, `--accent-line`, `--accent-hi`) so both dark and light themes resolve cleanly.
  - Remove the obsolete `.picture-mockup-content` and `.picture-mockup-content .spot-box` sticky-scroll rules.
  - Scroll ownership & mobile virtual keyboard fallback:
    - `.picture-page` owns vertical overflow (`height: calc(100vh - var(--nav-h, 48px)); height: calc(var(--picture-vh, 100dvh) - var(--nav-h, 48px)); overflow-y: auto;`).
    - `.picture-body.is-viewport` overrides `.picture-body` with `display: flex; flex-direction: column; flex: 1 0 auto; overflow: visible;` (it never shrinks below its children's minimum heights and never becomes a competing inner scroller).
    - `.picture-viewport` uses `flex: 1 1 0; min-height: 120px; overflow: hidden;`.
    - `.picture-body.is-viewport > .spot-box` uses `flex: none; position: static; bottom: auto; background: var(--bg);` (explicitly overriding `thread.css`'s `position: sticky; bottom: ...` so the composer stays below `.picture-viewport` and never covers the 120px canvas while scrolling) and hides `.spot-hint` (`display: none`) because the toolbar `.picture-hint` already shows the spot-mode instruction above the canvas; this also keeps `.spot-box` height constant on first tap so placing the pin never resizes `.picture-viewport` or shifts the pin.
    - When a phone soft keyboard shrinks `--picture-vh` so header + toolbar + 120px viewport + `.spot-box` exceed available height, `.picture-page` scrolls cleanly to reach both Send and Cancel.
- **`viewer/pages/picture.js`**:
  - Sync `--picture-vh` on `.picture-page` from `window.visualViewport.height + 'px'` on `visualViewport` `resize` (when `window.visualViewport` exists) so Android Chrome's visual-viewport keyboard shrink updates layout height and triggers `.picture-viewport`'s `ResizeObserver`.
  - Keep the `params.get('view') === 'image'` branch first (screenshots: mounts `WCPictureViewport` around `img.picture-shot`).
  - For the mockup branch (`card.format === 'mockup'` OR `card.kind === 'image'` with `card.mockup`, when `view !== 'image'`): remove the old `.picture-mockup-content` wrapper, set `tabindex="-1"` on `iframe.picture-mockup`, and mount `WCPictureViewport` around `.picture-mockup-wrap`.
  - Pass `viewport.viewportEl` as the `after` argument to `WCDiagram.spot(wrap, viewport.viewportEl, ...)` so `.spot-box` renders below `.picture-viewport` inside `#picture` (`.picture-body.is-viewport`).
  - Keep **forms**, **plain HTML artifacts**, **graphs/asides** routing, and **PNG/HTML downloads** unchanged (downloads always export full design dimensions regardless of zoom/pan).
- **`viewer/pages/diagram.js`** and **`viewer/pages/thread.css`**:
  - Fix `spot()` click-to-design coordinate conversion to use the actual rendered scale (`sx = r.width / spec.width`, `sy = r.height / spec.height`), removing `Math.min(1, ...)`.
  - Support optional `opts.canPlace` (`() => boolean`), `opts.onToggle` (`(active: boolean, placed: boolean) => void`, called on open, pin placement, cancel, and send), and `opts.toggleCancel` (`boolean`). When `opts.toggleCancel` is true:
    - While spot mode is active, the top-bar button text reads `"Cancel spot comment"` and carries class `active` (and is disabled while `d.pending` is true).
    - Clicking the button while active cancels the draft with the same logic and `if (d.pending) return;` guard as the composer's Cancel button.
    - When inactive, the button reads `"Comment on a spot"` without class `active`.
  - Keep the composer's existing `"Send"` and `"Cancel"` button labels in `diagram.js`.
  - In `viewer/pages/thread.css`, replace `.spot-pin`'s `margin: -8px 0 0 -8px;` with `transform: translate(-50%, -50%) scale(var(--spot-inv-scale, 1)); transform-origin: center;` so there is no double-offsetting on inline cards (where `--spot-inv-scale` defaults to `1`) and the pin stays centered and constant on-screen size at any zoom level on the picture page.
  - Inline thread mockup cards (`WCDiagram.mockup()` and `thread.js`) remain unchanged in layout and non-zoomable; `spot()` with no extra opts behaves identically to today.
- **`viewer/index.html`**:
  - Add `<button id="zoom-center" title="Reset view">Center</button>` in `#controls` immediately after `#zoom-in`.
  - Clicking `#zoom-center` calls `fitToView(); render();` (restoring the graph viewer's opening view: `k = 1`, centered on axes that fit within the 60px margin and anchored one margin in on oversized axes).
- **`viewer/AGENTS.md`**: Add `pages/picture-viewport.js` to the file table.
- **`viewer/test/firefox-specs.js`**: Add `app-picture-zoom.spec.js` and `app-mockups.spec.js`.

### 2. Picture Viewport Controller (`viewer/pages/picture-viewport.js`)

#### Public API
`window.WCPictureViewport.attach({ toolbarEl, bodyEl, contentEl, width, height, getSpotActive })` returns:
```js
{
  viewportEl,               // the created .picture-viewport element
  setHint(text),            // updates the .picture-hint text in the toolbar
  defaultHint(),            // returns device-appropriate idle hint text
  spotHint(placed),         // returns device-appropriate spot-mode hint text
  consumeSuppressedClick(), // returns true (and clears flag) if the latest gesture should suppress a spot click
  getState(),               // returns { scale, tx, ty, fitScale, isFitted }
  destroy(),                // disconnects ResizeObserver and removes window listeners
}
```

#### DOM Structure
- Adds class `is-viewport` to `bodyEl` (`#picture`).
- Creates `.picture-viewport` (`position: relative; flex: 1 1 0; min-height: 120px; overflow: hidden; touch-action: none; user-select: none; cursor: grab; background: var(--figure); border: 1px solid var(--line); border-radius: 8px;`) and appends it to `bodyEl`.
- Attach a `scroll` listener on `viewportEl` that resets `viewportEl.scrollTop = 0; viewportEl.scrollLeft = 0;` so native browser focus-scrolling inside an `overflow: hidden` container can never shift the canvas out of sync with `tx`/`ty`.
- Creates `.picture-stage` (`position: absolute; top: 0; left: 0; transform-origin: 0 0; will-change: transform;`) inside `.picture-viewport`, and appends `contentEl` inside `.picture-stage`.
- For mockups, `contentEl` is `.picture-mockup-wrap` containing the sandboxed `iframe.picture-mockup` (`width: m.width + 'px'`, `height: m.height + 'px'`, `scrolling="no"`, `tabindex="-1"`, `pointer-events: none` in CSS).
- For screenshots, `contentEl` is `img.picture-shot` (`pointer-events: none; user-select: none; -webkit-user-drag: none`). Wait for `img.complete && img.naturalWidth > 0` (or `load` event) before initial fit, then set `img.style.width = naturalWidth + 'px'` and `img.style.height = naturalHeight + 'px'`. If `naturalWidth === 0` (broken image), do not throw; avoid `NaN` transforms.
- Reflect current state on `.picture-viewport` via `data-zoom` (`scale.toFixed(4)`), `data-tx` (`tx.toFixed(2)`), `data-ty` (`ty.toFixed(2)`).

#### Transform Math, Bounds & Initial Open
- Viewport inner dimensions: `vpW = viewportEl.clientWidth`, `vpH = viewportEl.clientHeight`.
- Viewport inner origin for pointer math:
  - `innerLeft = rect.left + viewportEl.clientLeft`
  - `innerTop = rect.top + viewportEl.clientTop`
  - Pointer coordinates relative to the stage's coordinate space are `(px, py) = (clientX - innerLeft, clientY - innerTop)`. Both pointer-anchored zoom and button-centered zoom (`vpW / 2, vpH / 2`) use this same inner origin so the 1px border on `.picture-viewport` never causes drift.
- Content unscaled layout box: `contentW = contentEl.offsetWidth || width`, `contentH = contentEl.offsetHeight || height` (for mockups with a 1px border on `.picture-mockup`, this is `m.width + 2` x `m.height + 2`).
- Padding: `PAD = vpW <= 600 ? 8 : 16`.
- `fitScale()`:
  - If `vpW <= 0 || vpH <= 0 || contentW <= 0 || contentH <= 0`, return `1`.
  - `availW = Math.max(1, vpW - 2 * PAD)`, `availH = Math.max(1, vpH - 2 * PAD)`.
  - `return Math.min(1, availW / contentW, availH / contentH)`.
- Scale limits: `minScale() = Math.min(0.1, fitScale())`, `maxScale = 4`.
- `centerAt(targetScale)`:
  - `scale = clamp(targetScale, minScale(), maxScale)`.
  - `tx = (vpW - contentW * scale) / 2`, `ty = (vpH - contentH * scale) / 2`.
  - Apply `transform: translate(${tx}px, ${ty}px) scale(${scale})` and `--spot-inv-scale: ${1 / scale}` on `.picture-stage`.
- **Initial open**: `centerAt(fitScale())` with `isFitted = true`.
- **ResizeObserver on `.picture-viewport`**:
  - Track `(prevW, prevH)`.
  - If `isFitted` is true, re-run `centerAt(fitScale())`.
  - If `isFitted` is false, shift `tx += (vpW - prevW) / 2; ty += (vpH - prevH) / 2;` without changing `scale`, then clamp pan and render.
- **Pan clamping**:
  - `keepX = Math.min(48, contentW * scale / 2)`, `tx = clamp(tx, keepX - contentW * scale, vpW - keepX)`.
  - `keepY = Math.min(48, contentH * scale / 2)`, `ty = clamp(ty, keepY - contentH * scale, vpH - keepY)`.

#### Toolbar Controls (`.picture-toolbar`)
Rendered inside `#picture-toolbar` (`hidden = false`) for mockups and screenshots:
- Left: `<span class="picture-hint">`:
  - `isCoarse()` = `window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 600`.
  - `defaultHint()`: `isCoarse() ? 'Drag to pan · pinch to zoom' : 'Drag to pan · scroll to zoom'`.
  - `spotHint(placed)`:
    - Coarse/phone: `placed ? 'Tap the picture to move the pin' : 'Tap the picture to place a pin'`.
    - Fine/desktop: `placed ? 'Click the picture to move the pin' : 'Click the picture to place a pin'`.
- Right: `<div class="picture-zoom-controls" role="group" aria-label="Zoom controls">` with four buttons:
  1. `−` (`data-action="zoom-out"`, `aria-label="Zoom out"`): zooms by `1 / 1.25` around `(vpW / 2, vpH / 2)`; `disabled` when `scale <= minScale() + 0.001`.
  2. `<Math.round(scale * 100)>%` (`data-action="zoom-reset"`, `aria-label="Reset zoom"`): if `Math.abs(scale - 1) > 0.01`, calls `centerAt(1)` (`isFitted = false`); else if `fitScale() < 0.99`, calls `centerAt(fitScale())` (`isFitted = true`); else `centerAt(1)` (`isFitted = true`).
  3. `+` (`data-action="zoom-in"`, `aria-label="Zoom in"`): zooms by `1.25` around `(vpW / 2, vpH / 2)`; `disabled` when `scale >= maxScale - 0.001`.
  4. `Center / Fit` (`data-action="zoom-fit"`): calls `centerAt(fitScale())` and sets `isFitted = true`.
- Touch targets: on screens `<= 600px`, control buttons have `min-height: 44px; min-width: 44px;`.

#### Gestures, Pointer Capture & Click Suppression
- **Zoom around viewport-inner point `(px, py)`**:
  - `nextScale = clamp(scale * factor, minScale(), maxScale)`.
  - `tx = px - (px - tx) * (nextScale / scale)`, `ty = py - (py - ty) * (nextScale / scale)`, `scale = nextScale`, `isFitted = false`, clamp pan and render.
- **Wheel / trackpad pinch**:
  - `wheel` on `.picture-viewport` (`{ passive: false }`): `ev.preventDefault()`.
  - `delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaMode === 2 ? ev.deltaY * viewportEl.clientHeight : ev.deltaY`.
  - `factor = clamp(Math.exp(-delta * (ev.ctrlKey ? 0.01 : 0.0025)), 0.5, 2.0)`.
  - Zoom around `(ev.clientX - innerLeft, ev.clientY - innerTop)`.
- **Pointer drag & two-finger pinch (Pointer Events)**:
  - State: `activePointers = new Map()` (`pointerId -> { x, y, startX, startY, lastX, lastY }`), `pinchIds = null`, `prevMid = null`, `prevDist = 0`, `dragMoved = false`, `pinching = false`, `suppressNextClick = false`.
  - Listeners: `pointerdown` and `pointermove` on `viewportEl`; **`pointerup` and `pointercancel` on `window`** (removed in `destroy()`) so an uncaptured pointer released outside `.picture-viewport` always ends its sequence cleanly.
  - **On `pointerdown`**:
    - Ignore non-primary mouse buttons (`ev.pointerType === 'mouse' && ev.button !== 0`).
    - If `activePointers.size === 0`: reset `dragMoved = false`, `pinching = false`, `pinchIds = null`, `suppressNextClick = false`.
    - Store `activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, startX: ev.clientX, startY: ev.clientY, lastX: ev.clientX, lastY: ev.clientY })`.
    - **Do NOT call `setPointerCapture` on `pointerdown`**, so a stationary tap/click on `.spot-layer` dispatches its native `click` directly to `.spot-layer`.
    - If `activePointers.size === 2` (entering pinch): set `pinching = true`, `suppressNextClick = true`, `pinchIds = Array.from(activePointers.keys())`, compute initial `prevMid` (in viewport-inner coordinates) and `prevDist` from each pointer's `(lastX, lastY)`, and capture both pointers on `viewportEl` (try/catch).
  - **On `pointermove`**:
    - Look up `p = activePointers.get(ev.pointerId)`; if absent, return.
    - If `ev.pointerType === 'mouse' && (ev.buttons & 1) === 0`: run `endPointer(ev.pointerId)` cleanup and return so hover never pans.
    - Always update `p.lastX = ev.clientX; p.lastY = ev.clientY;`.
    - If `pinching`:
      - Update `p.x = ev.clientX; p.y = ev.clientY;`.
      - If `!pinchIds || !pinchIds.includes(ev.pointerId)` return (ignore a 3rd contact).
      - Read `a = activePointers.get(pinchIds[0])`, `b = activePointers.get(pinchIds[1])`; if both exist, compute new inner midpoint `(mx, my)` and `dist = Math.hypot(b.lastX - a.lastX, b.lastY - a.lastY)`.
      - If `prevDist > 0 && dist > 0`: compute `nextScale = clamp(scale * (dist / prevDist), minScale(), maxScale)`, then compute both the anchored scale translation AND midpoint movement together (`tx = prevMid.x - (prevMid.x - tx) * (nextScale / scale) + (mx - prevMid.x); ty = prevMid.y - (prevMid.y - ty) * (nextScale / scale) + (my - prevMid.y); scale = nextScale; isFitted = false;`), then **clamp pan and render once**.
      - Set `prevMid = { x: mx, y: my }; prevDist = dist;`.
      - Return.
    - Single-pointer branch (`activePointers.size === 1`):
      - If `!dragMoved`:
        - Compute `Math.hypot(ev.clientX - p.startX, ev.clientY - p.startY)`.
        - If `< 6`, return (do NOT update `p.x, p.y` yet so initial travel is preserved and threshold is a one-time transition).
        - Threshold crossed: set `dragMoved = true`, `suppressNextClick = true`, add `.is-panning` class, and call `viewportEl.setPointerCapture(ev.pointerId)` (try/catch).
      - Now `dragMoved` is true (stays true until pointer lifts, even if pointer returns near `startX, startY`):
        - `tx += ev.clientX - p.x; ty += ev.clientY - p.y;`
        - `p.x = ev.clientX; p.y = ev.clientY;`
        - `isFitted = false`, clamp pan and render.
  - **On `window` `pointerup` / `pointercancel`** (`endPointer(pointerId)`):
    - If `!activePointers.has(pointerId)`, return.
    - Remove `pointerId` from `activePointers`.
    - If `pinching`:
      - If `activePointers.size >= 2` and `pinchIds` lost a member, rebase `pinchIds` to the first two remaining keys and recompute `prevMid` and `prevDist` from their `(lastX, lastY)` (no jump).
      - If `activePointers.size === 1`, keep `pinching = true` and `suppressNextClick = true` until all fingers lift.
    - If `activePointers.size === 0`:
      - Reset `dragMoved = false`, `pinching = false`, `pinchIds = null`, `prevMid = null`, `prevDist = 0`, remove `.is-panning`.
      - Keep `suppressNextClick` as-is (true if drag/pinch occurred, false if stationary tap) until either `consumeSuppressedClick()` consumes it on `.spot-layer`'s click or the next `pointerdown` resets it.
- **Double-click**:
  - On `dblclick` inside `.picture-viewport`: if `getSpotActive && getSpotActive()`, do nothing. Otherwise, if `Math.abs(scale - fitScale()) < 0.02`, zoom to `Math.min(maxScale, Math.max(1, fitScale() * 2))` around `(ev.clientX - innerLeft, ev.clientY - innerTop)`; else `centerAt(fitScale())` (`isFitted = true`).
- **Keyboard shortcuts** (on mockup and screenshot picture pages):
  - `keydown` on `window` (ignoring `metaKey || ctrlKey || altKey` and `input`/`textarea`/`select`/`isContentEditable`):
    - `+` / `=`: zoom in (`1.25`) around viewport center.
    - `-` / `_`: zoom out (`1 / 1.25`) around viewport center.
    - `0`: `centerAt(fitScale())` (`isFitted = true`).
    - `1`: `centerAt(1)` (`isFitted = false`).

### 3. Spot Comments at Any Zoom Level (`viewer/pages/diagram.js` + `viewer/pages/picture.js`)

- In `viewer/pages/diagram.js`:
  - `spot()` click handler on `.spot-layer`:
    - If `opts.canPlace && !opts.canPlace()`, return.
    - Compute `sx = r.width / spec.width`, `sy = r.height / spec.height`; if `!(sx > 0 && sy > 0)` return.
    - `d.x = clamp((ev.clientX - r.left) / sx, spec.width)`, `d.y = clamp((ev.clientY - r.top) / sy, spec.height)`.
  - If `opts.toggleCancel` is true:
    - Clicking `btn` when `d && d.active` cancels the draft (guarded by `if (d.pending) return;`), calls `paint()`, and invokes `opts.onToggle && opts.onToggle(false, false)`.
    - `paint()` sets `btn.textContent = on ? 'Cancel spot comment' : 'Comment on a spot'`, `btn.classList.toggle('active', on)`, and `btn.disabled = !!(on && d.pending)`.
  - Call `opts.onToggle && opts.onToggle(on, placed)` whenever `paint()` reflects an active/placed transition (on open, pin placement, cancel, or send).
- In `viewer/pages/picture.js`:
  - Pass `viewport.viewportEl` as `after`, `toggleCancel: true`, `canPlace: () => !viewport.consumeSuppressedClick()`, and `onToggle: (active, placed) => { spotActive = active; viewport.setHint(active ? viewport.spotHint(placed) : viewport.defaultHint()); }`.

### 4. Graph Viewer Center Button (`viewer/index.html`)

- Add `<button id="zoom-center" title="Reset view">Center</button>` in `#controls` immediately after `#zoom-in`.
- Click handler calls `fitToView(); render();` (resetting to `k = 1` and the graph viewer's opening framing).

### 5. Existing Tests & New Tests

- **New spec `viewer/test/app-picture-zoom.spec.js`** (added to **`viewer/test/firefox-specs.js`**):
  1. Mockup opens fitted and centered on phone (`390x844`) and desktop (`1280x800`), with toolbar hint matching device (`Drag to pan · pinch to zoom` vs `Drag to pan · scroll to zoom`) and zoom readout showing fitted percentage; `Center / Fit` restores fitted centered state after zooming and panning.
  2. Zoom buttons (`+`, `−`, `%` toggle between 100% and Fit), mouse wheel anchored zoom (verifying content point under pointer stays anchored with no border-offset drift), mouse drag pan (including returning near start point after crossing 6px, releasing outside canvas without leaving hover-pan stuck, and pan clamping), double-click zoom toggle, keyboard shortcuts (`+`, `-`, `0`, `1`), and verifying keyboard Tab focus cannot scroll `.picture-viewport` (`scrollTop === 0 && scrollLeft === 0`).
  3. Touch gestures: single-finger drag pan and two-finger pinch-to-zoom (synthetic PointerEvent geometry check including sub-6px move before second contact and no slip near pan bounds, plus a trusted touch pinch check following `viewer/test/touch.spec.js`'s pattern) verifying zoom around midpoint without jumping on finger lift, and verifying a pinch in spot mode leaves the pin intact and an immediate next tap moves it.
  4. Spot comment while zoomed in (`> 100%`, e.g. 200%) and zoomed out (`< 100%`): toolbar hint transitions from `"place a pin"` to `"move the pin"` on first tap; stationary mouse click and touch tap place the pin and send accurate design `(x, y)` coordinates; pin visual center aligns with the tapped spot (no double offset) and placing the first pin does not resize the viewport or shift the pin; dragging pans without placing a pin; `"Cancel spot comment"` cancels the draft; double-click does not zoom in spot mode; shrinking visual viewport height (simulating phone soft keyboard) keeps `.spot-box` below `.picture-viewport` (`position: static`) while `.picture-page` scrolls to reach both Send and Cancel.
  5. Screenshot (`view=image`): opens fitted and centered, zooms to 100% and beyond, pans, and centers; Download link remains the original file.
  6. Graph viewer (`viewer/index.html`, directly and embedded on the picture page): clicking `#zoom-center` after panning and zooming resets `k = 1` and translation back to the opening `fitToView()` position.
  7. Forms and plain HTML artifacts on the picture page do NOT show `#picture-toolbar` and render as before.
- **Update existing specs whose assertions encoded the old un-zoomed scrolling layout**:
  - `viewer/test/app-mockups.spec.js` (lines 60–79, and add `app-mockups.spec.js` to **`viewer/test/firefox-specs.js`**): update the 1800x700 desktop test to assert the mockup opens fitted and centered inside `.picture-viewport` with inner layout `[390, 844]`, clicking the zoom `%` button shows it at `392x846`, and `#picture` has no overflow scrollbars.
  - `viewer/test/app-screenshot-view.spec.js` (lines 33–45): update the wide-screenshot test to assert it opens fitted and centered inside `.picture-viewport`, clicking the zoom `%` button renders it at `1200px` (100%), and Download still returns 200.
  - `viewer/test/app-spot-comment.spec.js` (lines 263–330 and 441–483): update the picture-page spot tests for the fitted-open viewport (no `scrollLeft` / `scrollIntoView()` on `.spot-layer`; use canvas-local visible hit points, pan instead of `scrollLeft`, and keep inline thread tests unchanged).

### 6. Validation Commands

Targeted commands per Spec item (full-suite run is performed before push per root `AGENTS.md`):

- Viewport zoom/pan/center, touch, spot comments at zoom, screenshots, and graph center (Chromium + Firefox):
  ```bash
  npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js
  ```
- Updated spot-comment, screenshot, and mockup specs (Chromium + Firefox):
  ```bash
  npm --prefix viewer run test:browser -- test/app-spot-comment.spec.js test/app-screenshot-view.spec.js test/app-mockups.spec.js
  ```
- Regression checks for picture routing, PNG/HTML exports, and `viewer/pages/**` name-guard check:
  ```bash
  npm --prefix viewer run test:browser -- test/app-pictures.spec.js test/app-picture-download.spec.js test/app-mockup-png.spec.js
  node --test machine/test/name-guard.test.js
  ```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Capturing every pointer on `pointerdown` routes `click` to `.picture-viewport` instead of `.spot-layer`, breaking pin placement. | upheld | Do not capture on `pointerdown`; capture only after the 6px drag threshold or when entering pinch (Section 2). |
| intent | major | `.spot-pin` centers with `margin: -8px 0 0 -8px`, not `translate(-50%, -50%)`; adding translate without removing margin double-offsets the pin. | upheld | Spec now replaces `margin: -8px 0 0 -8px` with `transform: translate(-50%, -50%) scale(var(--spot-inv-scale, 1))` in `thread.css` (Section 1 & 3). |
| intent | minor | Toolbar hint text differed from agreed mockups. | upheld | Matched agreed mockup strings: desktop `"Drag to pan · scroll to zoom"`, phone `"Drag to pan · pinch to zoom"`, spot mode `"Tap the picture to move the pin"` (Section 2). |
| intent | minor | Agreed spot mockup changes top-bar button to `"Cancel spot comment"` while active. | upheld | Added `opts.toggleCancel` in `diagram.js` to toggle label/active state and cancel draft with pending guard (Section 1 & 3). |
| intent | minor | Obsolete `.picture-mockup-content` wrapper and sticky `.spot-box` CSS left unspecified. | upheld | Explicitly specified removing `.picture-mockup-content` from `picture.js` and its CSS rules from `picture.css` (Section 1). |
| intent | minor | `WCPictureViewport.attach()` return value and methods (`consumeSuppressedClick`, `setHint`, `viewportEl`) were not defined. | upheld | Added explicit Public API block in Section 2. |
| intent | minor | `#zoom-center` position in `viewer/index.html` left open. | upheld | Fixed to immediately after `#zoom-in` inside `#controls` (Section 4). |
| mechanics | blocking | Capturing every pointer on `pointerdown` prevents `.spot-layer` from receiving `click` on stationary taps. | upheld | Fixed with deferred capture (same as intent #1) and explicit mouse/touch tap tests (Section 2 & 5). |
| mechanics | blocking | `viewer/test/app-mockups.spec.js:60-77` asserts 392x846 rendered box and `#picture` vertical overflow on open. | upheld | Added `app-mockups.spec.js` lines 60-79 to Section 5 test updates. |
| mechanics | major | Global click-suppression flag could expire early or swallow next valid tap after pinch/cancel; `suppressClickUntil` vs `suppressNextClick` undefined. | upheld | Replaced timeout with pointer-sequence `suppressNextClick` reset on every fresh `pointerdown` and tested pinch-then-tap (Section 2 & 5). |
| mechanics | major | `.spot-pin` double-offset from keeping `margin: -8px 0 0 -8px`. | upheld | Fixed in `thread.css` and added pin-center alignment assertion (Section 1, 3, 5). |
| mechanics | major | Mobile Chrome on-screen keyboard shrinks visual viewport while `100vh` stays fixed, pushing `.spot-box` Send/Cancel off-screen. | upheld | Added `visualViewport` `--picture-vh` sync, `100dvh` fallback, `min-height: 120px` on viewport, and `.picture-page` vertical scroll fallback + test (Section 1 & 5). |
| mechanics | major | Active spot button should become `"Cancel spot comment"` and cancel the draft. | upheld | Added `opts.toggleCancel` in `diagram.js` and test coverage (Section 1, 3, 5). |
| mechanics | minor | 6px drag threshold checked on every move could drop initial travel or stop tracking near start. | upheld | Specified one-time transition into `dragMoved = true` without updating `p.x/p.y` below threshold (Section 2). |
| mechanics | minor | Two-finger pinch did not specify updating moving pointer's stored coords or rebasing pair on 3rd contact / lift. | upheld | Specified `pinchIds` pair tracking, coordinate update before midpoint/dist, and rebase on lift (Section 2). |
| mechanics | minor | Anchor math subtracted outer border edge while stage starts inside border, causing zoom drift. | upheld | Used `rect.left + clientLeft` / `rect.top + clientTop` inner origin for all pointer/button math (Section 2). |
| mechanics | minor | `viewer/test/app-spot-comment.spec.js:441-483` artifact-path picture cases call `scrollIntoView()`. | upheld | Added lines 441-483 to Section 5 test updates. |
| mechanics | minor | Embedded graph `0` shortcut focus scope undefined. | upheld | Forwarded `0` from `picture.js` to same-origin graph iframe's `#zoom-center` and specified explicit test assertions for both `k` and translation (Section 1, 4, 5). |
| mechanics | minor | `--surface` and `--text` do not exist in `viewer/pages/app.css`. | upheld | Replaced with real `app.css` tokens (`--panel`, `--panel-2`, `--figure`, `--ink`, `--ink-2`, etc.) (Section 1). |

### Round 2 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:** Deferred pointer capture, pointer-sequence click suppression, public API, `.spot-pin` margin->transform, `toggleCancel` button, hint text, `.picture-mockup-content` removal, `visualViewport` keyboard fallback, real `app.css` tokens, `#zoom-center` placement + `0` forwarding, and test updates.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Composer hint/Send button text vs agreed mockup left unspecified. | upheld | Explicitly kept `diagram.js`'s `"Send"` / `"Cancel"` buttons (matching existing tests) and hid redundant `.spot-hint` on picture page since toolbar shows the hint (Section 1 & 3). |
| intent | minor | Graph `Center` button calls `fitToView()` which sets `k=1` and anchors oversized axes at margin rather than strictly centering. | upheld | Clarified title `"Reset view (k=1)"`, Spec §4 meaning, and §5 test 6 wording to match `fitToView()`'s opening view. |
| intent | minor | Spot-mode toolbar hint used `"Tap..."` on desktop. | upheld | Added `spotHint()` with coarse/fine split: phone `"Tap the picture to move the pin"`, desktop `"Click the picture to place or move the pin"` (Section 2 & 3). |
| mechanics | major | Uncaptured mouse sequence released outside canvas could stay active and pan on hover. | upheld | Bound `pointerup`/`pointercancel` on `window` and cleaned up mouse pointers in `pointermove` when `(ev.buttons & 1) === 0` (Section 2 & 5). |
| mechanics | major | `.picture-body.is-viewport` kept `flex: 1 1 auto; overflow: hidden` while `.picture-page` had `overflow-y: auto`, blocking scroll under keyboard shrink. | upheld | Set `.picture-body.is-viewport` to `flex: 1 0 auto; overflow: visible;` with `.picture-viewport` `flex: 1 1 0; min-height: 120px; overflow: hidden;` so `.picture-page` scrolls to Send/Cancel (Section 1 & 5). |
| mechanics | minor | First spot tap hides `.spot-hint`, growing canvas and shifting the pin. | upheld | Hid `.spot-hint` on `.picture-body.is-viewport > .spot-box` via CSS so composer height stays constant on first tap (Section 1 & 5). |
| mechanics | minor | Sub-6px move of finger 1 before finger 2 lands left stale coords for pinch init. | upheld | Tracked `lastX, lastY` on every move and initialized/rebased pinch from `(lastX, lastY)` (Section 2 & 5). |
| mechanics | minor | Picture-page `0` shortcut missed archived graph route (`?archive=&file=`). | upheld | Forwarded `0` for any non-sandboxed `iframe.picture-frame` (live `?path=` and archived `?archive=&file=`) and added archived graph to test 6 (Section 1 & 5). |
| mechanics | minor | Mockup mount condition joined two routes with "and". | upheld | Clarified `view=image` first, then `card.format === 'mockup'` OR (`card.kind === 'image'` with `card.mockup`) (Section 1). |
| mechanics | minor | Updated `app-mockups.spec.js` gains geometry/no-scrollbar assertions so belongs in `firefox-specs.js`. | upheld | Added `app-mockups.spec.js` to `viewer/test/firefox-specs.js` (Section 1 & 5). |
| mechanics | minor | Validation section omitted `node --test machine/test/name-guard.test.js`. | upheld | Added `node --test machine/test/name-guard.test.js` to Section 6 Validation Commands. |

### Round 3 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:** Window-bound pointerup/pointercancel and buttonless mouse guard, `.picture-page` scroll ownership, hidden redundant `.spot-hint`, `(lastX, lastY)` pinch init, device-aware `spotHint()`, graph `Center` wording and `0` forwarding, `app-mockups.spec.js` in Firefox list, `name-guard.test.js` in validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Graph `Center` tooltip `"Reset view (k=1)"` exposed internal variable `k`. | upheld | Changed tooltip to `title="Reset view"` (Section 1 & 4). |
| intent | minor | Phone spot hint said `"Tap the picture to move the pin"` before any pin was placed. | upheld | Made `spotHint(placed)` distinguish `"place a pin"` vs `"move the pin"` on both phone and desktop (Section 2, 3, 5). |
| intent | minor | Graph `0` keyboard shortcut and parent-window forwarding exceeded Decision 6's scope ("a Center/Fit button"). | upheld | Cut the unrequested graph `0` shortcut and parent forwarding; kept the `Center` button (Section 1, 4, 5). |
| mechanics | major | Shared `.spot-box` in `thread.css:480-481` has `position: sticky; bottom: ...`, which could overlap the 120px canvas while scrolling under a shrunk phone keyboard. | downgraded | Downgraded to `minor` (visual overlap only while typing with a shrunk phone keyboard; does not lose user work or block a worker) and fixed directly in Section 1 & 5 by setting `position: static; bottom: auto; background: var(--bg);` on `.picture-body.is-viewport > .spot-box`. |
| mechanics | minor | Pinch clamping order could clamp before midpoint movement near a pan bound. | upheld | Updated Section 2 pinch branch to compute both anchored scale and midpoint translation before clamping and rendering once. |
| mechanics | minor | Keyboard Tab focus inside sandboxed `.picture-mockup` iframe could scroll `overflow: hidden` `.picture-viewport`. | upheld | Added `tabindex="-1"` on `iframe.picture-mockup` and `scrollTop = 0; scrollLeft = 0` reset on `viewportEl` `scroll` event + test check (Section 1, 2, 5). |
| mechanics | minor | Synthetic pinch did not exercise trusted touch capture/click targeting. | upheld | Added trusted touch pinch check (following `touch.spec.js`) alongside synthetic geometry assertions in Section 5 test 3. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Implement `WCPictureViewport`, picture page toolbar/layout, spot-comment zoom fix & toggle-cancel, and `viewer/AGENTS.md` | `viewer/pages/picture-viewport.js`, `viewer/pages/picture.html`, `viewer/pages/picture.css`, `viewer/pages/picture.js`, `viewer/pages/diagram.js`, `viewer/pages/thread.css`, `viewer/AGENTS.md` | `standard / claude-sonnet-5-5` | `wc-495e9a4cef51-worker` | `npm --prefix viewer run test:browser -- test/app-pictures.spec.js test/app-picture-download.spec.js test/app-mockup-png.spec.js` && `node --test machine/test/name-guard.test.js` | done |
| T2 | Add `#zoom-center` button in graph viewer calling `fitToView(); render();` | `viewer/index.html` | `light / gpt-6-luna` | `wc-495e9a4cef51-worker-2` | `npm --prefix viewer run test:browser -- test/browser.spec.js test/app-views.spec.js` | done |
| T3 | Update `app-mockups.spec.js`, `app-screenshot-view.spec.js`, `app-spot-comment.spec.js` for fitted-open viewport | `viewer/test/app-mockups.spec.js`, `viewer/test/app-screenshot-view.spec.js`, `viewer/test/app-spot-comment.spec.js` | `standard / gpt-6.1-terra` (attempt 3: fixed pixel-click formula in brief) | `wc-495e9a4cef51-worker-7` | `npm --prefix viewer run test:browser -- test/app-spot-comment.spec.js test/app-screenshot-view.spec.js test/app-mockups.spec.js` | done |
| T4 | Add `app-picture-zoom.spec.js` and update `viewer/test/firefox-specs.js` | `viewer/test/app-picture-zoom.spec.js`, `viewer/test/firefox-specs.js` | `standard / claude-sonnet-5-5` (attempt 3: full checklist brief) | `wc-495e9a4cef51-worker-8` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js` | done |

## Log

- 2026-11-29: Created PLAN.md after IDEA.md confirmation and mapper completion (`a1634628`).
- 2026-11-29: All planning questions and mockup agreement settled; moved PLAN.md to `ready-for-review`.
- 2026-11-29: Triaged Round 1 (19 findings across intent and mechanics lenses, all upheld and resolved in Spec); started Round 2.
- 2026-11-29: Triaged Round 2 (11 findings: 2 major, 9 minor, all upheld and resolved in Spec); starting Round 3.
- 2026-11-29: Triaged Round 3 (clean: 0 blocking/major upheld; 1 reported major downgraded to minor and fixed, 6 minor upheld and fixed). Added Spec Mermaid diagram and set `status: approved`.
- 2026-11-29 — T2 accepted (band: scout): Added `#zoom-center` button in `viewer/index.html` calling `fitToView(); render();`. No unreported choices.
- 2026-11-29 — Choice: T1, `picture.css`: capped `.picture-body.is-viewport > .spot-box` at `max-width: 480px` with `width: 100%; margin-top: 8px; padding: 0;`, matching the removed rule and `mockup-phone-spot.html`.
- 2026-11-29 — Choice: T1, `picture.css`: styled `.picture-viewport .picture-mockup` with `--line-2` border and translucent black drop shadow (`rgb(0 0 0 / .45)`), added `width: max-content` on `.picture-stage`, `cursor: grabbing` on `.picture-viewport.is-panning .spot-layer`, and focus-visible/disabled overrides on `.picture-zoom-controls button`.
- 2026-11-29 — Choice: T1, `picture.css`: gave `.picture-bar h1` `flex: 1 1 auto` and wrapped top-bar buttons left-aligned with `12px` page padding and `36px` min-height at `<= 600px` (applies across picture page modes).
- 2026-11-29 — Choice: T1, `picture-viewport.js`: disabled zoom buttons and gated transforms until screenshot loads (staying disabled on broken images), cleared `toolbarEl.textContent` before populating, and called `preventDefault()` on handled shortcut keys.
- 2026-11-29 — Choice: T1, `diagram.js`: deduplicated `onToggle` so moving an already-placed pin does not re-fire `onToggle`.
- 2026-11-29 — T1 accepted (band: bigger-scout): Implemented `WCPictureViewport`, picture page toolbar/layout, spot-comment zoom fix and `toggleCancel`, and `viewer/AGENTS.md` entry; posted 3 mockup-comparison build screenshots.
- 2026-11-29 — Choice: T3, `viewer/test/app-spot-comment.spec.js`: panned diagonally at 100% zoom so exact target coordinate `(100, 200)` is visible on both axes before clicking.
- 2026-11-29 — T3 accepted (band: scout): Updated `app-mockups.spec.js`, `app-screenshot-view.spec.js`, and `app-spot-comment.spec.js` for fitted-open viewport; 60/60 browser tests pass in Chromium and Firefox.
- 2026-11-29 — Choice: T4, `viewer/test/app-picture-zoom.spec.js`: used 600x900 mockup fixture (fitted < 100% on both phone and desktop), 1 design-px / `scale/2 + 1` CSS-px spot tolerances, `1` + three `+` presses (195%) for ~200%, CDP midpoint tolerance 1.5 px with `touchEnd` remaining-point check, synthetic touch drag + dispatched `click`/`dblclick` in touch spot mode, `--picture-vh: 360px` plus 420px viewport resize for keyboard shrink, direct `scrollTop/Left` reset check in focus-scroll test, and middle-button drag for graph pan.
- 2026-11-29 — T4 accepted (band: bigger-scout): Added `viewer/test/app-picture-zoom.spec.js` covering all 7 Spec §5 groups (53 passed, 1 CDP-only skip in Firefox) and added `app-picture-zoom.spec.js` and `app-mockups.spec.js` to `viewer/test/firefox-specs.js`.
- 2026-11-29 — Verification Attempt 1: Claude (`verifier-3`) PASS; GPT (`verifier-5`, replacing stalled `verifier-4`) FAIL with 2 gaps (phone form/HTML layout shift from unscoped `picture.css` mobile rules, and phone spot textarea height 81px vs 58px / button wrap). Created `REMEDIATION-1.md`.
- 2026-11-29 — Choice: R1-1, `viewer/pages/picture.css:3`: left `.picture-page`'s `100dvh` height and `overflow-y: auto` unscoped (matches pre-change headless Chromium measurements).
- 2026-11-29 — Choice: R1-1, `viewer/pages/picture.css:45`: applied `height: 58px; min-height: 58px;` on `.picture-body.is-viewport > .spot-box .spot-text` at all viewport widths.
- 2026-11-29 — R1-1 accepted (band: scout): Scoped viewport-only `picture.css` rules to `.picture-page.has-viewport`, set `.spot-text` height to `58px`, and added phone form/HTML right-alignment regression test (139/140 browser tests + name-guard pass).
- 2026-11-29 — Verification Attempt 2: Claude (`verifier-6`) PASS; GPT (`verifier-7`) FAIL with 1 gap (browser pinch at 390×844 shrunk form/HTML/graph `#picture` height via unscoped `visualViewport` resize handler and `100dvh`/`--picture-vh` rule). Created `REMEDIATION-2.md`.
- 2026-11-29 — Choice: R2-1, `viewer/pages/picture.js`: guarded inside the existing `visualViewport` listener using `.picture-page.has-viewport` rather than conditionally binding on mount.
- 2026-11-29 — Choice: R2-1, `viewer/test/app-picture-zoom.spec.js`: allowed ±2px around 724px for initial layout height before requiring exact equality after shrink; used CDP 4x page scale in Chromium and dispatched `resize` in Firefox.
- 2026-11-29 — R2-1 accepted (band: scout): Scoped `--picture-vh` / `100dvh` / `overflow-y: auto` and the `visualViewport` resize handler to `.picture-page.has-viewport`, and added pinch/shrink regression tests for form, HTML, graph, and mockup pages (147/148 browser tests + name-guard pass).
- 2026-11-29 — Verification Attempt 3 (commit `3b2a17ab`): Claude (`verifier-8`) PASS; GPT (`verifier-9`) passed every functional, layout, export, and Spec §6 check and flagged only the hidden "Comment on this spot" label, which the lead confirmed to dismiss because PLAN.md Spec §1 and Round 2 explicitly hide `.spot-hint` on the picture page. Attempt 3 PASS (0 rare paths accepted).

---
slug: sidebar-collapse-buttons
status: implementing
created: 2026-12-02
---

# Redesign the thread page sidebar collapse buttons

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all planning questions settled.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Overlap with e082234c5c05: Keep both left and right sidebar collapse buttons in this plan (shared work: left thread list `.col-list` on the thread page; e082234c5c05 is adding search/sort below `.list-head` and not changing `#list-collapse`). (overlap card b55497a5-b7db-4467-9f72-75fc38a6b20b) | Their toolbar sits below `.list-head` and leaves the collapse button untouched, so both changes fit together. | user |
| 2 | Overlap with 593edb26ba91: Keep both left and right sidebar collapse buttons in this plan (shared work: right files panel `.col-side` on the thread page; 593edb26ba91 is adding desktop right-sidebar resizing via `--side-track`, `.col-side-resize`, and a `#side-collapse` click listener for `syncAria()`, and is not redesigning `#side-collapse`). (overlap card f545615d-cad7-4848-b7b8-cb5cf46c6e44) | Both collapse controls should match, and we can keep the collapse design compatible with the right-sidebar resize handle and `--side-track`. | user |
| 3 | Agreed mockup: `docs/plans/sidebar-collapse-buttons/artifacts/mockup-option-b-hover-tabs.html` (Option B with hover-only divider edge tabs, replacing the initial Options A/B/C comparison). | Collin chose Option B with hover-only edge tabs ("do B, but they only appear when the edge is hovered over") and confirmed the updated mockup. | user |
| 4 | Reveal edge tabs on keyboard focus (`:focus-visible`) and keep them subtly visible on coarse-pointer / no-hover screens (`@media (hover: none)` at `>= 900px`); hide them while dragging a sidebar resize handle (`body.col-resizing`). | Preserves keyboard accessibility and tablet usability without adding visual noise on desktop, and prevents tabs from interfering during a resize drag. | defaulted |
| 5 | Define `--side-track` on `.shell` using `clamp(250px, var(--side-w, 320px), 400px)` at `>= 1100px` and `clamp(250px, var(--side-w, 250px), 320px)` at `900–1099px`, and use `var(--side-track)` for the right column track and `.col-edge-side` positioning. | Keeps the right edge tab aligned to the divider at all desktop widths and preserves thread `593edb26ba91`'s `--side-w` right-sidebar resize clamp. | review-round-1 |
| 6 | Place `.col-edge` at `z-index: 10` (above `.thread-head` at `9` and `.col-main`, below `.col-list`/`.col-side` and their child resize handles at `11`), offset the open `.col-toggle` button 4px past the divider onto the `.col-main` side (`left: 4px` / `right: 4px` inside an 8px `.col-edge` strip starting at `--list-track` / `--side-track`, placing the 17px button's near edge at `track + 4px` — ~13px off the mockup's divider-centered position — so the full 8px resize handle and sidebar scrollbars stay unobstructed), and place `.col-edge-list` before `.col-list` and `.col-edge-side` before `.col-side` in DOM order. | Prevents any stacking-context interception of resize drags or sidebar scrollbars, guarantees gap-free hover handoff from the resize handle to the button, gives both dividers symmetric full-height hover reveal, and preserves logical keyboard Tab order. | review-round-2 |

## Spec

### Mockups

- `docs/plans/sidebar-collapse-buttons/artifacts/mockup-option-b-hover-tabs.html` — Thread page desktop (`1280×800`), showing both sidebars open (left divider at rest, right divider hovered) and both sidebars collapsed (left outer edge at rest, right outer edge hovered).

### Overview

Replace the thread page's bordered `«` / `»` sidebar collapse buttons and 44px collapsed rails on wide screens (`>= 900px`) with hover-only slim chevron tabs along the vertical divider edges (and along the outer viewport edges when collapsed). Collapsing a sidebar hides it completely (`0px` column, full width for the chat).

```mermaid
flowchart LR
  subgraph Layers["Desktop z-index layers (>= 900px)"]
    Main[".col-main & .thread-head (z: 9)"]
    Edge[".col-edge strips & .col-toggle (z: 10)"]
    Side[".col-list / .col-side & resize handles (z: 11)"]
  end
  Rest["At rest (opacity: 0, pointer-events: none)"]
  Reveal["Revealed (opacity: 1, pointer-events: auto)"]
  Drag["Resize drag (body.col-resizing -> opacity: 0)"]
  Rest -->|"hover divider/edge, :focus-visible, or touch tap"| Reveal
  Reveal -->|"pointer leaves / blur / toggle"| Rest
  Reveal -->|"drag resize handle"| Drag
  Drag -->|"pointer up"| Rest
```

### 1. Markup (`viewer/pages/thread.html`)

- Remove `#list-collapse` from inside `.col-list .list-head` (leaving `#new-toggle` in `.list-head`).
- Remove `#side-collapse` from inside `.col-side`.
- Add two edge-tab containers as direct children of `.shell.on-thread` in logical Tab order:
  - Place `.col-edge-list` immediately **before** `<nav class="col-list">`:
    ```html
    <div class="col-edge col-edge-list">
      <button type="button" id="list-collapse" class="col-toggle" aria-controls="list" aria-expanded="true" aria-label="Hide the thread list" title="Hide the thread list">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5"/></svg>
      </button>
    </div>
    ```
  - Place `.col-edge-side` immediately **before** `<aside class="col-side">`:
    ```html
    <div class="col-edge col-edge-side">
      <button type="button" id="side-collapse" class="col-toggle" aria-controls="files" aria-expanded="true" aria-label="Hide the files panel" title="Hide the files panel">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5 8 6 4.5 9.5"/></svg>
      </button>
    </div>
    ```
- Because `.col-edge` is `position: fixed` on desktop (`>= 900px`) and `display: none` below `900px`, it stays out of grid flow while preserving natural keyboard focus order (`#list-collapse` → `.col-list` → `.col-main` → `#side-collapse` → `.col-side`).
- Keep the exact IDs `#list-collapse` and `#side-collapse`, `aria-controls`, `aria-expanded`, `aria-label`, and `title`.

### 2. Grid tracks & full collapse (`viewer/pages/app.css`, `viewer/pages/thread.css`)

- In `viewer/pages/app.css`:
  - On `.shell`: define `--side-track: clamp(250px, var(--side-w, 320px), 400px);` and use `grid-template-columns: var(--list-track) minmax(0, 1fr) var(--side-track);`.
  - Inside `@media (min-width: 900px) and (max-width: 1099px)` on `.shell`: define `--side-track: clamp(250px, var(--side-w, 250px), 320px);` and keep `grid-template-columns: var(--list-track) minmax(0, 1fr) var(--side-track);`.
  - Inside `@media (min-width: 900px)`: set `.col-list, .col-side { z-index: 11; }` (raising both sidebar stacking contexts above `.col-edge` at `z-index: 10` while staying below `#app-nav` and popups at `z-index: 20+`, so `.col-list-resize` and `.col-side-resize` inside those stacking contexts always receive pointer events above `.col-edge`).
  - Keep `.shell.no-side` and `@media (max-width: 899px)` unchanged.
- In `viewer/pages/thread.css` (inside `@media (min-width: 900px)`):
  - Remove the old 44px rail rules for `.list-collapsed` and `.side-collapsed` (including the 900–1099px override block, since `--side-track` already adapts per breakpoint).
  - **Left collapsed** (`.shell.on-thread.list-collapsed`):
    - `.col-list { display: none; }` (hides `.col-list` and its child `.col-list-resize`).
    - `grid-template-columns: minmax(0, 1fr) var(--side-track);`
  - **Right collapsed** (`body:not(.aside-open) .shell.on-thread.side-collapsed`):
    - `.col-side { display: none; }` (hides `.col-side` and its child `.col-side-resize` if present).
    - `grid-template-columns: var(--list-track) minmax(0, 1fr);`
  - **Both collapsed** (`body:not(.aside-open) .shell.on-thread.list-collapsed.side-collapsed`):
    - `grid-template-columns: minmax(0, 1fr);`
  - **Assistant / project-lead threads** (`body.assistant-thread`):
    - `.col-side` remains hidden; `.col-edge-side { display: none; }`.
    - Both `body.assistant-thread .shell.on-thread.list-collapsed` and `body.assistant-thread .shell.on-thread.list-collapsed.side-collapsed` use `grid-template-columns: minmax(0, 1fr);` (removing the old `44px minmax(0, 1fr)` rule on both selectors).
  - **Aside open** (`body.aside-open`):
    - `.col-side` stays visible even if `.side-collapsed` is on `.shell`; `body.aside-open .col-edge-side { display: none; }`.
    - `body.aside-open .shell.on-thread.list-collapsed` still collapses `.col-list` and uses `grid-template-columns: minmax(0, 1fr) var(--side-track);`.
  - **Floating assistant popup** (`viewer/pages/assistant-popup.css`):
    - No change needed; existing `html:has(.shell.on-thread.side-collapsed) .wc-asst-float` rule continues to match because `.side-collapsed` stays on `.shell.on-thread`.

### 3. Hover-only edge tabs (`viewer/pages/thread.css`)

- Below `900px`: `.col-edge { display: none; }` (tabs never appear on phone / narrow screens).
- At `>= 900px`:
  - **Full-height divider hover strip (`.col-edge`):**
    - `position: fixed; top: var(--nav-h); bottom: 0; z-index: 10;` (strictly above `.thread-head` at `z-index: 9` and `.col-main`, and strictly below `.col-list` / `.col-side` at `z-index: 11`, so the sidebars' child resize handles `.col-list-resize` / `.col-side-resize` always win hit-testing along the entire divider height).
    - **When open:**
      - `.col-edge-list`: `left: var(--list-track); width: 8px;` (covers `[track, track + 8px]`: its inner 4px `[track, track + 4px]` sits underneath `.col-list-resize` at `z-index: 11` so dragging is never blocked, and its outer 4px `[track + 4px, track + 8px]` extends into `.col-main`'s padding and overlaps `.col-toggle`'s left edge for gap-free hover handoff).
      - `.col-edge-side`: `right: var(--side-track); width: 8px;` (covers `[right: track, right: track + 8px]`: when `.col-side-resize` is present inside `.col-side` at `z-index: 11`, `[right: track, right: track + 4px]` sits underneath it; when `.col-side-resize` is absent, the full 8px strip provides full-height hover detection; its outer 4px overlaps `.col-toggle`'s right edge for gap-free hover handoff).
    - **When collapsed:**
      - `.shell.on-thread.list-collapsed .col-edge-list`: `left: 0; width: 20px;`
      - `body:not(.aside-open) .shell.on-thread.side-collapsed .col-edge-side`: `right: 0; width: 20px;`
      - Hovering anywhere along the 20px outer viewport edge reveals the reopen tab.
  - **Tab button (`.col-edge .col-toggle`):**
    - Positioned inside `.col-edge` at `position: absolute; top: 105px;` (matching `mockup-option-b-hover-tabs.html` `.handle { top: 105px }`), shifted 4px onto the `.col-main` side of the divider so it never covers `.col-list-resize`, `.col-side-resize`, or either sidebar's scrollbar while overlapping `.col-edge` by 4px so moving the pointer from the resize handle onto the tab never drops `:hover`:
      - Open left (`.col-edge-list .col-toggle`): `left: 4px;` (spans `[var(--list-track) + 4px, var(--list-track) + 21px]`, overlapping `.col-edge-list`'s `[track + 4px, track + 8px]` exposed strip and touching `.col-list-resize` with 0px gap).
      - Open right (`.col-edge-side .col-toggle`): `right: 4px;` (spans `[right: var(--side-track) + 4px, right: var(--side-track) + 21px]`, overlapping `.col-edge-side`'s `[right: track + 4px, right: track + 8px]` exposed strip and touching `.col-side-resize` with 0px gap).
      - Collapsed left (`.shell.on-thread.list-collapsed .col-edge-list .col-toggle`): `left: 0; border-radius: 0 8px 8px 0; border-left: 0;`
      - Collapsed right (`body:not(.aside-open) .shell.on-thread.side-collapsed .col-edge-side .col-toggle`): `right: 0; border-radius: 8px 0 0 8px; border-right: 0;`
    - Dimensions & theme colors: `display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 34px; min-height: 34px; padding: 0; border-radius: 8px; background: var(--panel-2); border: 1px solid var(--line); color: var(--dim); cursor: pointer;`
    - Hover / keyboard-focus styling (never on mouse `:focus`):
      - `.col-edge .col-toggle:hover, .col-edge .col-toggle:focus-visible { background: var(--panel); color: var(--ink); border-color: var(--accent-line); box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent-vis) 14%, transparent); }`
      - `.col-edge .col-toggle:focus-visible { outline: 2px solid var(--accent-vis); outline-offset: 2px; }`
    - Chevron direction: `.col-toggle[aria-expanded="false"] svg { transform: rotate(180deg); }`
  - **Hover-only visibility & pointer rules:**
    - At rest: `.col-edge .col-toggle { opacity: 0; pointer-events: none; transition: opacity .15s ease, background .12s ease, color .12s ease; }` (and `@media (prefers-reduced-motion: reduce) { .col-edge .col-toggle { transition: none; } }`).
    - Revealed (`opacity: 1; pointer-events: auto;`) ONLY on:
      - `.col-edge:hover .col-toggle`
      - `.col-edge .col-toggle:focus-visible` (never `:focus-within`, so mouse clicks do not leave the tab stuck visible after the pointer leaves)
      - `.col-edge.touch-reveal .col-toggle` (for touch taps on mixed-input devices whose primary pointer can hover)
      - `.shell.on-thread:has(.col-list-resize:hover) .col-edge-list .col-toggle`
      - `.shell.on-thread:has(.col-side-resize:hover) .col-edge-side .col-toggle`
    - No-hover / coarse-pointer fallback (`@media (min-width: 900px) and (hover: none)`): `.col-edge .col-toggle { opacity: 0.7; pointer-events: auto; }`.
    - **Drag suppression (placed last, beating every reveal rule including `:has(...)`, `:focus-visible`, `.touch-reveal`, and `@media (hover: none)`):**
      - `body.col-resizing .shell.on-thread .col-edge { pointer-events: none; }`
      - `body.col-resizing .shell.on-thread .col-edge .col-toggle, body.col-resizing .shell.on-thread:has(.col-list-resize:hover) .col-edge-list .col-toggle, body.col-resizing .shell.on-thread:has(.col-side-resize:hover) .col-edge-side .col-toggle { opacity: 0; pointer-events: none; }`

### 4. Script (`viewer/pages/thread.js`)

- Update the collapse toggle loop in `viewer/pages/thread.js` (lines 71–89):
  - Keep toggling `list-collapsed` / `side-collapsed` on `.shell`, `aria-expanded`, `title`, `aria-label`, and `localStorage` keys `wheelchair.listCollapsed` / `wheelchair.sideCollapsed` (`'1'` / `'0'`).
  - Remove `btn.textContent = shut ? shutGlyph : openGlyph;` so the button's inline SVG chevron is preserved.
  - When expanding a sidebar on click (`!next`), call `window.dispatchEvent(new Event('resize'))` so any sidebar resize separator (`.col-list-resize` in `threads.js` and `.col-side-resize` if present) immediately resyncs its `aria-valuenow` / `aria-valuemax` if the viewport crossed a breakpoint while collapsed.
  - On mixed-input devices (touchscreen laptops where `@media (hover: none)` does not match): listen for `pointerdown` (`e.pointerType === 'touch'`) on `.col-edge` (when the tap did not hit `.col-toggle` directly) to add `.touch-reveal` on that `.col-edge`, and clear `.touch-reveal` on any outside `pointerdown` or after clicking `.col-toggle`.

### 5. User guide (`docs/guide/`)

- In `docs/guide/threads.md` under `### How do I find my way around the app?`, note that on desktop (`>= 900px`) you can hover the vertical divider edges (or the outer viewport edge once collapsed) to hide or show the thread list and Files panel, and update its `Source:` line references for `viewer/pages/thread.html`, `viewer/pages/thread.css`, and `viewer/pages/thread.js`.
- Check `docs/guide/README.md` (index) and update it if any guide section title or summary changes.
- Check every `Source:` reference across `docs/guide/*.md` pointing into `viewer/pages/thread.html`, `viewer/pages/app.css`, `viewer/pages/thread.css`, or `viewer/pages/thread.js` (including `docs/guide/asides-diagrams-mockups.md`, `docs/guide/stubs.md`, and `docs/guide/sudo.md`) and update any line numbers that shift.

### 6. Tests & Validation

Update `viewer/test/app-ui.spec.js` (which runs in both Chromium and Firefox per `viewer/test/firefox-specs.js`):
- In the desktop layout test (`viewer/test/app-ui.spec.js:43`) and resize tests (`lines 204–206`, plus any merged `593edb26ba91` right-resize collapse test):
  - Remove the old `#new-toggle` / `#list-collapse` vertical-center alignment assertion (`lines 61-63`) and replace it with divider-edge geometry assertions (e.g., `#list-collapse` sits immediately right of `.col-list`'s divider, `#side-collapse` sits immediately left of `.col-side`'s divider).
  - Locate `#list-collapse` and `#side-collapse` on the page (not inside `.col-list` or `.col-side`; also migrate any `side.locator('#side-collapse')` calls if `593edb26ba91` has merged before implementation).
  - Because `.col-toggle` has `pointer-events: none` at rest, update every mouse collapse and reopen step (`lines 64`, `68`, `204–206`, and any merged Files-resize collapse calls) to reveal the tab first by hovering its current divider or viewport edge (when open on the left: `.col-list-resize` or the exposed outer 4px of `.col-edge-list`; when open on the right: `.col-side-resize` if present or the exposed outer 4px of `.col-edge-side`, falling back to `.col-edge-side` when `.col-side-resize` is absent; when collapsed: `.col-edge-list` / `.col-edge-side` at the viewport edge) and then clicking `#list-collapse` or `#side-collapse` via real pointer movement/click (verifying the mouse handoff from divider to tab actually works).
- Add/extend assertions in `viewer/test/app-ui.spec.js` covering:
  1. **Hover-only, mouse handoff & keyboard reveal:** At rest both `#list-collapse` and `#side-collapse` have computed `opacity: '0'`. Hovering `.col-list-resize` on the left and `.col-side-resize` (if present, else `.col-edge-side`) on the right reveals the corresponding tab (`opacity: '1'`), moving the mouse from the divider onto the tab keeps it visible (`opacity: '1'`) and clickable, and after clicking `#list-collapse` or `#side-collapse` and moving the pointer away, the tab fades back to `opacity: '0'`. Tabbing via keyboard to `#list-collapse` (confirming logical Tab order before `#new-toggle` / list rows) reveals it (`:focus-visible`, `opacity: '1'`) and pressing Enter/Space toggles collapse.
  2. **Resize-handle coexistence & drag suppression:** Starting a resize drag on `.col-list-resize` inside the tab's vertical band (`top + 105px`) resizes `.col-list` cleanly (proving `.col-edge` does not intercept pointer events on the resize handle), and while the pointer is down (`body.col-resizing`), `#list-collapse` has computed `opacity: '0'`.
  3. **Full 0px collapse & persistence:** Clicking `#list-collapse` hides `.col-list` and `.col-list-resize`, persists `wheelchair.listCollapsed = '1'` across reload, and collapsing -> resizing viewport `1280 → 1099 → 1280` -> reopening restores the saved width AND resyncs `.col-list-resize`'s `aria-valuenow` (not `0`). Clicking `#side-collapse` hides `.col-side`, persists `wheelchair.sideCollapsed = '1'` across reload, and collapsing both gives `.col-main` full width with `noSideScroll`.
  4. **`--side-track` / `--side-w` alignment:** Setting `--side-w` to a non-default width (e.g., `360px` at `1280×800`, and clamped at `1099×800`) keeps `#side-collapse` aligned to `.col-side`'s divider, including after collapse and reopen.
  5. **Aside, special threads, and floating assistant (in Firefox-covered `app-ui.spec.js`):** With saved `sideCollapsed = '1'`, opening an aside shows `.col-side` and hides `.col-edge-side`, and closing the aside restores the collapsed right track; on an assistant / project-lead thread (`body.assistant-thread`), `.col-edge-side` is hidden and `#list-collapse` expands `.col-main` to full width (including when both `listCollapsed` and `sideCollapsed` are saved as `'1'`); with Files collapsed, the floating assistant button (when offered) stays visible and clickable without overlap.
  6. **Phone viewport (`390×844`):** Both `.col-edge-list` and `.col-edge-side` are hidden.

**Validation commands:**
```bash
node --test machine/test/name-guard.test.js
npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-ui.spec.js viewer/test/app-asides.spec.js viewer/test/app-assistant.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-assistant-popup.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** Claude / `claude-opus-5-5` (intent); GPT / `gpt-6.2-sol` (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `.col-edge:focus-within` keeps tab visible with accent styling after a mouse click | upheld | Replaced with `.col-edge .col-toggle:focus-visible` only; mouse clicks fade out on pointer leave |
| intent | minor | Appending both `.col-edge` containers after `.col-side` puts collapse toggles last in Tab order | upheld | Moved `.col-edge-list` before `.col-list` and `.col-edge-side` before `.col-side` |
| intent | minor | Right divider lacks full-height hover strip when `.col-side-resize` is not merged yet | upheld | Made `.col-edge-side` a full-height 8px divider hover strip at `z-index: 14` (below `.col-side-resize` at 15) |
| intent | minor | 24px open left hover zone overlaps `.col-list` scrollbar and `.col-list-resize` drag handle | upheld | Positioned open `.col-toggle` buttons on the `.col-main` side of the 8px divider strip (`pointer-events: none` at rest) |
| mechanics | blocking | 24px open hover band at `z-index: 16` blocks 112px of `.col-list-resize` drag handle | upheld | Lowered `.col-edge` to `z-index: 14` (below resize handles at 15) and placed buttons outside the 8px drag strip; added drag-in-band test |
| mechanics | blocking | Fixed `--side-track` values disable `593edb26ba91`'s `--side-w` right-sidebar resize clamp | upheld | Defined `--side-track` with the exact `clamp(250px, var(--side-w, ...), ...)` formulas at both breakpoints and added test |
| mechanics | blocking | `:focus-within` keeps tab visible after mouse click + pointer departure | upheld | Switched to `:focus-visible` and added click-and-leave + Tab/Enter/Space tests |
| mechanics | blocking | `body.col-resizing` opacity override loses specificity to `:has(.col-list-resize:hover)` | upheld | Added explicit high-specificity `body.col-resizing` suppression rules placed last; added pointer-down opacity assertion |
| mechanics | blocking | Existing `app-ui.spec.js:61` `#new-toggle`/`#list-collapse` alignment assertion would fail | upheld | Explicitly replaced with divider-geometry assertions and noted migrating `side.locator('#side-collapse')` if merged |
| mechanics | minor | Collapsing, crossing a breakpoint, and reopening leaves `.col-list-resize` `aria-valuenow="0"` | upheld | Specified dispatching `window` `resize` event on expand in `thread.js` and added breakpoint-collapse-reopen test |
| mechanics | minor | Appending toggles after `.col-side` breaks logical keyboard Tab order | upheld | Placed `.col-edge-list` before `.col-list` and `.col-edge-side` before `.col-side`; added sequential Tab test |
| mechanics | minor | Hidden-right-tab assertion doesn't verify aside/special-thread/floating-popup layout in Firefox | upheld | Added those layout assertions directly to Firefox-covered `viewer/test/app-ui.spec.js` |
| mechanics | minor | Guide exemption conflicts with `CONTRIBUTING.md:43` and shifting `Source:` lines | upheld | Added Spec §5 updating `docs/guide/threads.md` and `docs/guide/asides-diagrams-mockups.md` |
| mechanics | minor | Targeted validation omitted `node --test machine/test/name-guard.test.js` | upheld | Added `node --test machine/test/name-guard.test.js` to Spec §6 |

### Round 2 — 2026-12-02

**Lanes:** Claude / `claude-opus-5-5` (intent); GPT / `gpt-6.2-sol` (mechanics); cross-family: yes.

**Changed since Round 1:**
- Switched reveal and focus styling from `:focus-within` / `:focus` to `.col-toggle:focus-visible` only so mouse clicks fade out when the pointer leaves.
- Lowered `.col-edge` to `z-index: 14` (full-height 8px divider strip on both sides, below resize handles at `z-index: 15`) and positioned the open `.col-toggle` buttons on the `.col-main` side (`left: 8px` / `right: 8px`) with `pointer-events: none` at rest, eliminating overlap with resize handles and scrollbars while giving both dividers symmetric full-height hover.
- Placed explicit `body.col-resizing` suppression rules last to beat all reveal rules including `:has(...)`, `:focus-visible`, and `@media (hover: none)`.
- Changed `--side-track` in `app.css` to use `clamp(250px, var(--side-w, 320px), 400px)` (and `clamp(250px, var(--side-w, 250px), 320px)` at 900–1099px).
- Moved `.col-edge-list` before `.col-list` and `.col-edge-side` before `.col-side` in `thread.html` for logical Tab order.
- Added `window.dispatchEvent(new Event('resize'))` on expand in `thread.js` to resync separator ARIA values after viewport changes while collapsed.
- Added Spec §5 (`docs/guide/threads.md` and `docs/guide/asides-diagrams-mockups.md` updates) and expanded Spec §6 tests + `node --test machine/test/name-guard.test.js`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | Open hide tab sits outside the 8px `.col-edge` reveal strip with `pointer-events: none` at rest, so moving from the divider onto the tab drops `:hover` and makes it unclickable | upheld | Positioned open `.col-edge` at `var(--list-track)` / `var(--side-track)` (`width: 8px`) and `.col-toggle` at `left: 4px` / `right: 4px` so the tab overlaps `.col-edge` by 4px and touches the resize strip with 0px gap; added explicit mouse-handoff test |
| intent | minor | Open tab's `.col-main`-side offset and `top: 95px` differed from `mockup-option-b-hover-tabs.html` (`top: 105px`, centered) without recording the decision | upheld | Restored `top: 105px` to match the mockup and recorded the deliberate 4px `.col-main`-side offset in Decision Log #6 |
| mechanics | blocking | `.col-list` / `.col-side` sticky `z-index: 10` creates a stacking context, so sibling `.col-edge` at `z-index: 14` still intercepts drags on `.col-list-resize` / `.col-side-resize` | upheld | Raised `.col-list, .col-side` to `z-index: 11` in `app.css` and lowered `.col-edge` to `z-index: 10` in `thread.css` (above `.thread-head` at 9, strictly below the sidebars and their child resize handles at 11) |
| mechanics | blocking | Existing direct `.click()` calls in `app-ui.spec.js:64, 68, 204–206` (and any merged Files resize test) fail on hover-only tabs with `pointer-events: none` at rest | upheld | Specified in Spec §6 that every mouse collapse/reopen call hovers its divider or viewport edge before clicking `#list-collapse` / `#side-collapse` |
| mechanics | minor | Guide scope omitted `docs/guide/README.md` and other guide `Source:` references (`stubs.md`, `sudo.md`) that can shift when editing `thread.js` | upheld | Expanded Spec §5 to check `docs/guide/README.md` and all `docs/guide/*.md` `Source:` references into edited viewer files |

### Round 3 — 2026-12-02

**Lanes:** Claude / `claude-opus-5-5` (intent); GPT / `gpt-6.2-sol` (mechanics); cross-family: yes.

**Changed since Round 2:**
- Raised `.col-list, .col-side` to `z-index: 11` in `app.css` and lowered `.col-edge` to `z-index: 10` in `thread.css` (above `.thread-head` at `9`, strictly below the sidebar stacking contexts and their child resize handles).
- Positioned open `.col-edge-list` at `left: var(--list-track); width: 8px;` and `.col-edge-side` at `right: var(--side-track); width: 8px;`, with open `.col-toggle` at `left: 4px` / `right: 4px` (`top: 105px` matching the mockup), giving 4px overlap for gap-free mouse hover handoff while keeping the 8px resize strip completely unobstructed; recorded the 4px offset in Decision Log #6.
- Updated Spec §5 to cover `docs/guide/README.md` and all `docs/guide/*.md` `Source:` references into edited files.
- Updated Spec §6 to require hovering the divider/viewport edge before every mouse collapse/reopen click in `viewer/test/app-ui.spec.js` (lines 64, 68, 204–206, plus any merged Files resize test) and explicitly test the mouse handoff from divider to tab.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Spec §2 did not explicitly name `body.assistant-thread .shell.on-thread.list-collapsed.side-collapsed` (at `thread.css:576`) alongside `.list-collapsed` | upheld | Named both selectors in Spec §2 as `grid-template-columns: minmax(0, 1fr)` and added the both-collapsed assistant-thread case to Spec §6 item 5 |
| mechanics | minor | Right-divider hover test targeting `.col-edge-side` midpoint can be intercepted by `.col-side-resize` once merged | upheld | Specified hovering `.col-side-resize` when present (or the exposed outer 4px of `.col-edge-side`), falling back to `.col-edge-side` when absent |
| mechanics | minor | Touchscreen laptops with hover-capable primary pointers never match `@media (hover: none)`, leaving touch users without a tap-to-reveal path | upheld | Added `.touch-reveal` class toggled on `pointerdown` (`pointerType === 'touch'`) on `.col-edge` in Spec §3 & §4 (cleared on outside tap or toggle) |
| mechanics | minor | Decision Log #6 called the offset a 4px shift from the mockup rather than 4px past the divider (~13px off the mockup's centered pill) | upheld | Clarified Decision Log #6 to reference the divider (`track + 4px`, ~13px off the mockup's divider-centered position) |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Implement hover-only divider edge collapse tabs, `--side-track`, z-index layering, 0px collapse, and `thread.js` toggle/touch/resize behavior | `viewer/pages/thread.html`, `viewer/pages/app.css`, `viewer/pages/thread.css`, `viewer/pages/thread.js` | standard / `gpt-6.1-terra` | `wc-b340ee33eef1-worker` | `node --test machine/test/name-guard.test.js`, targeted Playwright specs (`app-asides`, `app-assistant`, `app-project-lead`, `app-assistant-popup`) | done |
| T2 | Update and expand Playwright browser tests for edge tabs, hover handoff, resize coexistence, persistence, and special layouts | `viewer/test/app-ui.spec.js` | standard / `gpt-6.1-terra` | `wc-b340ee33eef1-worker-5` | `node --test machine/test/name-guard.test.js`, `viewer/test/app-ui.spec.js` (Chromium + Firefox) | done |
| T3 | Update user guide (`docs/guide/threads.md`, `docs/guide/README.md`) and script-remap shifted `Source:` line references across `docs/guide/*.md` | `docs/guide/` | standard / `gpt-6.1-terra` | `wc-b340ee33eef1-worker-3` | Script-verified `Source:` citations across `docs/guide/*.md` | done |

## Log

- 2026-12-02: Confirmed IDEA.md (mode: thorough), created PLAN.md, started designer for three sidebar collapse options, messaged `wc-593edb26ba91-lead` about right-sidebar overlap, and asked Collin about overlap with `e082234c5c05`.
- 2026-12-02: `wc-593edb26ba91-lead` replied that its fix is verified and running its pre-push full suite; it adds `--side-track` on `.shell`, `.col-side-resize` inside `.col-side` (hidden by `.side-collapsed`), and hooks `#side-collapse` click for `syncAria()`. Ensure our Spec stays compatible with `--side-track`, `.col-side-resize`, and `#side-collapse`.
- 2026-12-02: Collin chose Option B with hover-only edge tabs and confirmed `mockup-option-b-hover-tabs.html`. Stopped designer, completed pre-review overlap check (no new overlaps), finalized Spec, and moved PLAN.md to `status: approved`.
- 2026-12-02: Triaged Round 1 (14 findings across intent & mechanics; all 14 upheld and fixed in Spec), updated PLAN.md, and launched Round 2 reviewers.
- 2026-12-02: Triaged Round 2 (5 findings across intent & mechanics; all 5 upheld and fixed in Spec: z-index stacking context fix, gap-free divider-to-tab hover handoff, mockup `top: 105px` + Decision Log #6 offset note, hover-before-click test migration, full guide `Source:` upkeep), updated PLAN.md, and launched Round 3 reviewers.
- 2026-12-02: Round 3 clean (0 blocking, 0 major; 4 minor findings all upheld and resolved). Added Spec Mermaid diagram, set `status: approved`, verified Ready check (`wc.js session list` ok, `codex/preflight.sh` fresh 37h remaining), and posted approval card.
- 2026-12-02 — Choice: T1, viewer/pages/thread.js: used a document-level pointerdown listener to clear touch reveal on outside input and coordinate the two edges.
- 2026-12-02 — T1 accepted (band: scout): merged `wc-b340ee33eef1-w1` (hover-only edge tabs, `--side-track`, z-index layering, 0px collapse, touch reveal and resize resync); `name-guard.test.js` and 73/74 targeted Playwright tests passed, and the 1 timeout in `app-asides.spec.js:51` was confirmed pre-existing on pre-T1 baseline (`8540111c2`). Dispatched T2 and T3 in parallel.
- 2026-12-02 — Choice: T3, docs/guide/threads.md: added explicit citations for both collapse buttons, breakpoint, edge positions, hover reveal, and click behavior to support the new desktop sidebar guidance.
- 2026-12-02 — T3 accepted (band: scout): merged `wc-b340ee33eef1-w3` (updated `docs/guide/threads.md`, confirmed `docs/guide/README.md` unchanged, and script-remapped all 62 targeted `Source:` citations across 9 guide files with 0 mismatches).
- 2026-12-02 — T2 attempt 1 (`wc-b340ee33eef1-worker-2`) hit fails-twice guardrail on item 7 (38/40 passed; aside test used header `.aside-list` dropdown which hits a pre-existing `.col-list` z-index overlap on main). Stopped worker-2 and dispatched fresh T2-2 (`wc-b340ee33eef1-worker-4`) with sharpened brief (open aside via `.aside-mark`, use `test.afterEach` for `page.unrouteAll`).
- 2026-12-02 — T2 attempt 2 (`wc-b340ee33eef1-worker-4`) hit fails-twice guardrail on item 7 (42/44 passed; routed aside fixture used `item.message_id` instead of `item.id` per `viewer/pages/thread.js:1137`, so `.aside-mark` never rendered). Stopped worker-4 and dispatched fresh T2-3 (`wc-b340ee33eef1-worker-5`) with exact `item.id` anchor note.
- 2026-12-02 — Choice: T2, viewer/test/app-ui.spec.js: used a 50px list resize to establish a 360px saved width and exercise restoration.
- 2026-12-02 — Choice: T2, viewer/test/app-ui.spec.js: exercised both assistant and project-lead thread states by modifying the chat response, and tested saved collapse state after reload for each.
- 2026-12-02 — Choice: T2, viewer/test/app-ui.spec.js: approached each tab horizontally at its midpoint to test handoff from the divider within its vertical band.
- 2026-12-02 — T2 accepted (band: scout): merged `wc-b340ee33eef1-w5` (all 8 Spec §6 test requirements in `viewer/test/app-ui.spec.js` plus `test.afterEach` route cleanup); `name-guard.test.js` (2/2) and `app-ui.spec.js` (42/42 across Chromium and Firefox) passed.

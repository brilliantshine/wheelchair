---
slug: sidebar-collapse-buttons
status: ready-for-review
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
| 6 | Place the open edge-tab buttons on the `.col-main` side of the 8px divider resize zone (at `z-index: 14`, below `.col-list-resize` / `.col-side-resize` at `z-index: 15`) with `pointer-events: none` at rest, and place `.col-edge-list` before `.col-list` and `.col-edge-side` before `.col-side` in DOM order. | Prevents any overlap with sidebar scrollbars or resize handles, gives both dividers symmetric full-height hover reveal, and preserves logical keyboard Tab order. | review-round-1 |

## Spec

### Mockups

- `docs/plans/sidebar-collapse-buttons/artifacts/mockup-option-b-hover-tabs.html` — Thread page desktop (`1280×800`), showing both sidebars open (left divider at rest, right divider hovered) and both sidebars collapsed (left outer edge at rest, right outer edge hovered).

### Overview

Replace the thread page's bordered `«` / `»` sidebar collapse buttons and 44px collapsed rails on wide screens (`>= 900px`) with hover-only slim chevron tabs along the vertical divider edges (and along the outer viewport edges when collapsed). Collapsing a sidebar hides it completely (`0px` column, full width for the chat).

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
    - `body.assistant-thread .shell.on-thread.list-collapsed` uses `grid-template-columns: minmax(0, 1fr);`.
  - **Aside open** (`body.aside-open`):
    - `.col-side` stays visible even if `.side-collapsed` is on `.shell`; `body.aside-open .col-edge-side { display: none; }`.
    - `body.aside-open .shell.on-thread.list-collapsed` still collapses `.col-list` and uses `grid-template-columns: minmax(0, 1fr) var(--side-track);`.
  - **Floating assistant popup** (`viewer/pages/assistant-popup.css`):
    - No change needed; existing `html:has(.shell.on-thread.side-collapsed) .wc-asst-float` rule continues to match because `.side-collapsed` stays on `.shell.on-thread`.

### 3. Hover-only edge tabs (`viewer/pages/thread.css`)

- Below `900px`: `.col-edge { display: none; }` (tabs never appear on phone / narrow screens).
- At `>= 900px`:
  - **Full-height divider hover strip (`.col-edge`):**
    - `position: fixed; top: var(--nav-h); bottom: 0; z-index: 14;` (strictly above `.col-main` and `.col-list`/`.col-side` at `z-index: 10`, and strictly below `.col-list-resize` / `.col-side-resize` at `z-index: 15`, so resize dragging works along the entire divider height without obstruction).
    - **When open:**
      - `.col-edge-list`: `left: calc(var(--list-track) - 4px); width: 8px;`
      - `.col-edge-side`: `right: calc(var(--side-track) - 4px); width: 8px;`
      - Both sides provide full-height divider hover detection even when `.col-side-resize` is not present; when `.col-list-resize` or `.col-side-resize` is present at `z-index: 15`, it owns the 8px drag strip and reveals the tab via `:has(...)`.
    - **When collapsed:**
      - `.shell.on-thread.list-collapsed .col-edge-list`: `left: 0; width: 20px;`
      - `body:not(.aside-open) .shell.on-thread.side-collapsed .col-edge-side`: `right: 0; width: 20px;`
      - Hovering anywhere along the 20px outer viewport edge reveals the reopen tab.
  - **Tab button (`.col-edge .col-toggle`):**
    - Positioned inside `.col-edge` at `position: absolute; top: 95px;` (matching `mockup-option-b-hover-tabs.html`), on the `.col-main` side of the 8px divider strip so it never covers `.col-list-resize`, `.col-side-resize`, or either sidebar's scrollbar:
      - Open left (`.col-edge-list .col-toggle`): `left: 8px;` (starts at `var(--list-track) + 4px`, touching the resize strip with 0px gap).
      - Open right (`.col-edge-side .col-toggle`): `right: 8px;` (starts at `var(--side-track) + 4px`, touching the divider strip with 0px gap).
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
      - `.shell.on-thread:has(.col-list-resize:hover) .col-edge-list .col-toggle`
      - `.shell.on-thread:has(.col-side-resize:hover) .col-edge-side .col-toggle`
    - No-hover / coarse-pointer fallback (`@media (min-width: 900px) and (hover: none)`): `.col-edge .col-toggle { opacity: 0.7; pointer-events: auto; }`.
    - **Drag suppression (placed last, beating every reveal rule including `:has(...)`, `:focus-visible`, and `@media (hover: none)`):**
      - `body.col-resizing .shell.on-thread .col-edge { pointer-events: none; }`
      - `body.col-resizing .shell.on-thread .col-edge .col-toggle, body.col-resizing .shell.on-thread:has(.col-list-resize:hover) .col-edge-list .col-toggle, body.col-resizing .shell.on-thread:has(.col-side-resize:hover) .col-edge-side .col-toggle { opacity: 0; pointer-events: none; }`

### 4. Script (`viewer/pages/thread.js`)

- Update the collapse toggle loop in `viewer/pages/thread.js` (lines 71–89):
  - Keep toggling `list-collapsed` / `side-collapsed` on `.shell`, `aria-expanded`, `title`, `aria-label`, and `localStorage` keys `wheelchair.listCollapsed` / `wheelchair.sideCollapsed` (`'1'` / `'0'`).
  - Remove `btn.textContent = shut ? shutGlyph : openGlyph;` so the button's inline SVG chevron is preserved.
  - When expanding a sidebar on click (`!next`), call `window.dispatchEvent(new Event('resize'))` so any sidebar resize separator (`.col-list-resize` in `threads.js` and `.col-side-resize` if present) immediately resyncs its `aria-valuenow` / `aria-valuemax` if the viewport crossed a breakpoint while collapsed.

### 5. User guide (`docs/guide/threads.md`, `docs/guide/asides-diagrams-mockups.md`)

- In `docs/guide/threads.md` under `### How do I find my way around the app?`, note that on desktop (`>= 900px`) you can hover the vertical divider edges (or the outer viewport edge once collapsed) to hide or show the thread list and Files panel, and update its `Source:` line references for `viewer/pages/thread.html`, `viewer/pages/thread.css`, and `viewer/pages/thread.js`.
- In `docs/guide/asides-diagrams-mockups.md`, check and update its `Source:` reference to `viewer/pages/thread.css:548` (`.spot-layer`) if line numbers shift.

### 6. Tests & Validation

Update `viewer/test/app-ui.spec.js` (which runs in both Chromium and Firefox per `viewer/test/firefox-specs.js`):
- In the desktop layout test (`viewer/test/app-ui.spec.js:43`):
  - Remove the old `#new-toggle` / `#list-collapse` vertical-center alignment assertion (`lines 61-63`) and replace it with divider-edge geometry assertions (e.g., `#list-collapse` sits immediately right of `.col-list`'s divider, `#side-collapse` sits immediately left of `.col-side`'s divider).
  - Locate `#list-collapse` and `#side-collapse` on the page (not inside `.col-list` or `.col-side`; also migrate any `side.locator('#side-collapse')` calls if `593edb26ba91` has merged before implementation).
- Add/extend assertions in `viewer/test/app-ui.spec.js` covering:
  1. **Hover-only & keyboard reveal:** At rest both `#list-collapse` and `#side-collapse` have computed `opacity: '0'`. Hovering `.col-list-resize` / `.col-edge-side` reveals the corresponding tab (`opacity: '1'`). After clicking `#list-collapse` or `#side-collapse` with the mouse and moving the pointer away, the tab fades back to `opacity: '0'`. Tabbing via keyboard to `#list-collapse` (confirming logical Tab order before `#new-toggle` / list rows) reveals it (`:focus-visible`, `opacity: '1'`) and pressing Enter/Space toggles collapse.
  2. **Resize-handle coexistence & drag suppression:** Starting a resize drag on `.col-list-resize` inside the tab's vertical band (`top + 95px`) resizes `.col-list` cleanly, and while the pointer is down (`body.col-resizing`), `#list-collapse` has computed `opacity: '0'`.
  3. **Full 0px collapse & persistence:** Clicking `#list-collapse` hides `.col-list` and `.col-list-resize`, persists `wheelchair.listCollapsed = '1'` across reload, and collapsing -> resizing viewport `1280 → 1099 → 1280` -> reopening restores the saved width AND resyncs `.col-list-resize`'s `aria-valuenow` (not `0`). Clicking `#side-collapse` hides `.col-side`, persists `wheelchair.sideCollapsed = '1'` across reload, and collapsing both gives `.col-main` full width with `noSideScroll`.
  4. **`--side-track` / `--side-w` alignment:** Setting `--side-w` to a non-default width (e.g., `360px` at `1280×800`, and clamped at `1099×800`) keeps `#side-collapse` aligned to `.col-side`'s divider, including after collapse and reopen.
  5. **Aside, special threads, and floating assistant (in Firefox-covered `app-ui.spec.js`):** With saved `sideCollapsed = '1'`, opening an aside shows `.col-side` and hides `.col-edge-side`, and closing the aside restores the collapsed right track; on an assistant / project-lead thread (`body.assistant-thread`), `.col-edge-side` is hidden and `#list-collapse` expands `.col-main` to full width; with Files collapsed, the floating assistant button (when offered) stays visible and clickable without overlap.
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

**Lanes:** *(pending)*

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

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: Confirmed IDEA.md (mode: thorough), created PLAN.md, started designer for three sidebar collapse options, messaged `wc-593edb26ba91-lead` about right-sidebar overlap, and asked Collin about overlap with `e082234c5c05`.
- 2026-12-02: `wc-593edb26ba91-lead` replied that its fix is verified and running its pre-push full suite; it adds `--side-track` on `.shell`, `.col-side-resize` inside `.col-side` (hidden by `.side-collapsed`), and hooks `#side-collapse` click for `syncAria()`. Ensure our Spec stays compatible with `--side-track`, `.col-side-resize`, and `#side-collapse`.
- 2026-12-02: Collin chose Option B with hover-only edge tabs and confirmed `mockup-option-b-hover-tabs.html`. Stopped designer, completed pre-review overlap check (no new overlaps), finalized Spec, and moved PLAN.md to `status: ready-for-review`.
- 2026-12-02: Triaged Round 1 (14 findings across intent & mechanics; all 14 upheld and fixed in Spec), updated PLAN.md, and launched Round 2 reviewers.

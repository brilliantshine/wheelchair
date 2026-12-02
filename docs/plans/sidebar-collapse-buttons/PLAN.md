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
| 5 | Define `--side-track` on `.shell` (`320px` at `>= 1100px`, `250px` at `900–1099px`) and use `var(--side-track)` for the right column track and `.col-edge-side` positioning. | Keeps the right edge tab aligned to the divider at all desktop widths and stays directly compatible with thread `593edb26ba91`'s `--side-track` right-sidebar resize variable. | defaulted |

## Spec

### Mockups

- `docs/plans/sidebar-collapse-buttons/artifacts/mockup-option-b-hover-tabs.html` — Thread page desktop (`1280×800`), showing both sidebars open (left divider at rest, right divider hovered) and both sidebars collapsed (left outer edge at rest, right outer edge hovered).

### Overview

Replace the thread page's bordered `«` / `»` sidebar collapse buttons and 44px collapsed rails on wide screens (`>= 900px`) with hover-only slim chevron tabs sitting on the vertical divider edges (and on the outer viewport edges when collapsed). Collapsing a sidebar hides it completely (`0px` column, full width for the chat).

### 1. Markup (`viewer/pages/thread.html`)

- Remove `#list-collapse` from inside `.col-list .list-head` (leaving `#new-toggle` in `.list-head`).
- Remove `#side-collapse` from inside `.col-side`.
- Add two edge-tab containers as direct children of `.shell.on-thread` (after `.col-side`):
  ```html
  <div class="col-edge col-edge-list">
    <button type="button" id="list-collapse" class="col-toggle" aria-controls="list" aria-expanded="true" aria-label="Hide the thread list" title="Hide the thread list">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5"/></svg>
    </button>
  </div>
  <div class="col-edge col-edge-side">
    <button type="button" id="side-collapse" class="col-toggle" aria-controls="files" aria-expanded="true" aria-label="Hide the files panel" title="Hide the files panel">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5 8 6 4.5 9.5"/></svg>
    </button>
  </div>
  ```
- Keep the exact IDs `#list-collapse` and `#side-collapse`, `aria-controls`, `aria-expanded`, `aria-label`, and `title`.

### 2. Grid tracks & full collapse (`viewer/pages/app.css`, `viewer/pages/thread.css`)

- In `viewer/pages/app.css`:
  - Define `--side-track: 320px;` on `.shell` (at `>= 900px`) and use `grid-template-columns: var(--list-track) minmax(0, 1fr) var(--side-track);`.
  - Inside `@media (min-width: 900px) and (max-width: 1099px)`, set `--side-track: 250px;` on `.shell` and keep `grid-template-columns: var(--list-track) minmax(0, 1fr) var(--side-track);`.
  - Keep `.shell.no-side` and `@media (max-width: 899px)` unchanged.
- In `viewer/pages/thread.css` (inside `@media (min-width: 900px)`):
  - Remove the old 44px rail rules for `.list-collapsed` and `.side-collapsed`.
  - **Left collapsed** (`.shell.on-thread.list-collapsed`):
    - `.col-list { display: none; }` (this also hides `.col-list-resize`, which is a child of `.col-list`).
    - `grid-template-columns: minmax(0, 1fr) var(--side-track);`
  - **Right collapsed** (`body:not(.aside-open) .shell.on-thread.side-collapsed`):
    - `.col-side { display: none; }` (this also hides `.col-side-resize` if present as a child of `.col-side`).
    - `grid-template-columns: var(--list-track) minmax(0, 1fr);`
  - **Both collapsed** (`body:not(.aside-open) .shell.on-thread.list-collapsed.side-collapsed`):
    - `grid-template-columns: minmax(0, 1fr);`
  - **Assistant / project-lead threads** (`body.assistant-thread`):
    - `.col-side` remains hidden; `.col-edge-side` is `display: none;`.
    - `.shell.on-thread.list-collapsed` uses `grid-template-columns: minmax(0, 1fr);`.
  - **Aside open** (`body.aside-open`):
    - `.col-side` stays visible even if `side-collapsed` is set on `.shell`; `.col-edge-side` is `display: none;`.
    - `body.aside-open .shell.on-thread.list-collapsed` still collapses `.col-list` and uses `grid-template-columns: minmax(0, 1fr) var(--side-track);`.
  - **Floating assistant popup** (`viewer/pages/assistant-popup.css`):
    - No change needed; existing `html:has(.shell.on-thread.side-collapsed) .wc-asst-float` rule continues to match because `.side-collapsed` stays on `.shell.on-thread`.

### 3. Hover-only edge tabs (`viewer/pages/thread.css`)

- Below `900px`: `.col-edge { display: none; }` (tabs never appear on phone / narrow screens).
- At `>= 900px`:
  - **Hit zone (`.col-edge`):**
    - `position: fixed; z-index: 16; display: flex; align-items: center; justify-content: center;`
    - **When open:** compact vertical hover band centered at the tab's vertical position (`top: calc(var(--nav-h) + 56px); height: 112px; width: 24px;`) so the rest of the divider remains unobstructed for dragging `.col-list-resize` (and `.col-side-resize`).
      - `.col-edge-list`: `left: calc(var(--list-track) - 12px);`
      - `.col-edge-side`: `right: calc(var(--side-track) - 12px);`
    - **When collapsed:** full-height slim hover strip along the outer viewport edge (`top: var(--nav-h); bottom: 0; height: auto; width: 20px; align-items: flex-start; padding-top: 95px;`) so hovering anywhere along the outer edge reveals the reopen tab:
      - `.shell.on-thread.list-collapsed .col-edge-list`: `left: 0; justify-content: flex-start;`
      - `body:not(.aside-open) .shell.on-thread.side-collapsed .col-edge-side`: `right: 0; justify-content: flex-end;`
  - **Tab button (`.col-edge .col-toggle`):**
    - Matches `mockup-option-b-hover-tabs.html`: `display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 34px; min-height: 34px; padding: 0; border-radius: 8px; background: var(--panel-2); border: 1px solid var(--line); color: var(--dim); cursor: pointer;`
    - Hover / focus styling: `background: var(--panel); color: var(--ink); border-color: var(--accent-line); box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent-vis) 14%, transparent);`
    - Focus ring: `:focus-visible { outline: 2px solid var(--accent-vis); outline-offset: 2px; }`
    - Flush edge corners when collapsed:
      - `.shell.on-thread.list-collapsed .col-edge-list .col-toggle`: `border-radius: 0 8px 8px 0; border-left: 0;`
      - `body:not(.aside-open) .shell.on-thread.side-collapsed .col-edge-side .col-toggle`: `border-radius: 8px 0 0 8px; border-right: 0;`
    - Chevron direction: rotate the inline SVG 180° when collapsed (`.col-toggle[aria-expanded="false"] svg { transform: rotate(180deg); }`).
  - **Hover-only visibility:**
    - At rest: `opacity: 0; transition: opacity .15s ease, background .12s ease, color .12s ease;` (respecting `@media (prefers-reduced-motion: reduce) { .col-edge .col-toggle { transition: none; } }`).
    - Revealed (`opacity: 1;`) when:
      - `.col-edge:hover .col-toggle`
      - `.col-edge:focus-within .col-toggle`
      - `.shell.on-thread:has(.col-list-resize:hover) .col-edge-list .col-toggle`
      - `.shell.on-thread:has(.col-side-resize:hover) .col-edge-side .col-toggle`
    - On no-hover / coarse-pointer devices at `>= 900px` (`@media (hover: none)`): `.col-edge .col-toggle { opacity: 0.7; }`.
    - During active sidebar drag (`body.col-resizing`): `.col-edge { pointer-events: none; }` and `.col-edge .col-toggle { opacity: 0; }` so tabs never appear or intercept mouse events while dragging a resize handle.

### 4. Script (`viewer/pages/thread.js`)

- Update the collapse toggle loop in `viewer/pages/thread.js` (lines 71–89):
  - Keep toggling `list-collapsed` / `side-collapsed` on `.shell`, `aria-expanded`, `title`, `aria-label`, and `localStorage` keys `wheelchair.listCollapsed` / `wheelchair.sideCollapsed` (`'1'` / `'0'`).
  - Remove `btn.textContent = shut ? shutGlyph : openGlyph;` so the button's inline SVG chevron is preserved (its direction flips via CSS on `[aria-expanded="false"]`).

### 5. Non-goals & guide check

- No changes to phone / narrow (`< 900px`) layout, Files sheet, other pages (Agents, Projects, Settings), or `viewer/pages/threads.js` resize logic.
- `docs/guide/` does not document the sidebar collapse buttons, so no guide update is required.

### 6. Tests & Validation

Update `viewer/test/app-ui.spec.js` (which runs in both Chromium and Firefox per `viewer/test/firefox-specs.js`):
- Update the desktop layout test (`viewer/test/app-ui.spec.js:43`) and resize test (`viewer/test/app-ui.spec.js:182`) to locate `#list-collapse` inside `.shell` (via `.col-edge-list #list-collapse` or `#list-collapse`) instead of inside `.col-list`, hovering `.col-edge-list` before clicking.
- Verify:
  1. Both `#list-collapse` and `#side-collapse` have computed `opacity: 0` at rest and `opacity: 1` when their `.col-edge` is hovered or when focused via keyboard (`focus()`).
  2. Clicking `#list-collapse` hides `.col-list` and `.col-list-resize` completely (`toBeHidden()`), expands `.col-main`, and persists `wheelchair.listCollapsed = '1'` across reload; clicking it again restores `.col-list` at its saved width.
  3. Clicking `#side-collapse` hides `.col-side` completely (`toBeHidden()`), expands `.col-main`, and persists `wheelchair.sideCollapsed = '1'` across reload; clicking it again restores `.col-side`.
  4. Collapsing both gives `.col-main` full viewport width with no horizontal overflow (`noSideScroll`).
  5. At `900–1099px` (e.g. `1000×800`), `.col-edge-side` aligns to the `250px` right divider.
  6. On phone (`390×844`), both `.col-edge-list` and `.col-edge-side` are hidden.
  7. In an aside-open state and in an assistant/project-lead thread, `.col-edge-side` is hidden.

**Validation command (targeted browser specs):**
```bash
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

**Lanes:** *(pending)*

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

- 2026-12-02: Confirmed IDEA.md (mode: thorough), created PLAN.md, started designer for three sidebar collapse options, messaged `wc-593edb26ba91-lead` about right-sidebar overlap, and asked Collin about overlap with `e082234c5c05`.
- 2026-12-02: `wc-593edb26ba91-lead` replied that its fix is verified and running its pre-push full suite; it adds `--side-track` on `.shell`, `.col-side-resize` inside `.col-side` (hidden by `.side-collapsed`), and hooks `#side-collapse` click for `syncAria()`. Ensure our Spec stays compatible with `--side-track`, `.col-side-resize`, and `#side-collapse`.
- 2026-12-02: Collin chose Option B with hover-only edge tabs and confirmed `mockup-option-b-hover-tabs.html`. Stopped designer, completed pre-review overlap check (no new overlaps), finalized Spec, and moved PLAN.md to `status: ready-for-review`.

---
slug: graph-viewer-theme
status: ready-for-review
created: 2026-11-28
---

# Theme the graph viewer and its PNG export

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all planning questions are settled.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode set to `thorough`. | Collin picked Thorough so contrast edge cases, selector priority, Default Dark preservation, and PNG export are settled up front. | user |
| 2 | Load `theme-palette.js` and `theme.js` synchronously in `viewer/index.html` `<head>` before `<style>`, with complete Default Dark `:root` fallback tokens. | Prevents dark/light flash on reload, enables live saved-theme sync (both standalone and in Thread/aside/Picture iframes), and prevents undefined tokens on uncached first load. | defaulted |
| 3 | Express all graph-viewer colors and mode-dependent opacities as CSS custom properties rather than mode-scoped element selectors. | Keeps `.node .node-box`, `.node.selected .node-box`, and `.node.run-status-* .node-box` at their original flat specificity so light mode never overrides selection or status strokes. | defaulted |
| 4 | Keep iframe-owned background and computed-style inlining in `viewer/pages/picture-export.js`. | Capturing both background and SVG computed styles synchronously from the graph iframe guarantees exported PNGs always match the graph's rendered theme even across live updates. | defaulted |
| 5 | Use `--bad-text` (`#e09a96`) for `.status-tag.status-needs-you` and `.needs-text` across all dark presets including Default Dark, while keeping all other Default Dark colors and opacities identical. | Brings dark-mode "needs you" node text from 3.91:1 to 6.9:1 on Default Dark and passes 4.5:1 on every dark preset, matching the rest of the app. | user |
| 6 | Overlap with 28980f4e8feb: keep updating `viewer/test/theme-rendering.spec.js` in this plan (28980f4e8feb was also editing `viewer/test/theme-rendering.spec.js` for its composer fix, with no production-code overlap). (overlap card e55fadf0-31e8-437e-afa9-9b5230d97643) | No production overlap and the other thread is already verified; keeping our test updates together avoids splitting tests unnecessarily. | user |
| 7 | Approved the two v1 light-mode mockups: `docs/plans/graph-viewer-theme/graphs/mockup-graph-light-desktop.html` (1280×900) and `docs/plans/graph-viewer-theme/graphs/mockup-graph-light-phone.html` (390×844). | Light-mode node cards, selection highlights, status strokes, edges, detail panel, and banners are clear and match Wheelchair's light mode. | user |

## Spec

### Mockups

| File | Screen / state | Size |
|---|---|---|
| `docs/plans/graph-viewer-theme/graphs/mockup-graph-light-desktop.html` | Graph viewer in Light mode with Forest preset, expanded explanation panel, group region, selection, run-status nodes, edges, and overlapping detail panel (desktop) | 1280×900 |
| `docs/plans/graph-viewer-theme/graphs/mockup-graph-light-phone.html` | Graph viewer in Default Light with narrow scrollable topbar, active touch Select button, collapsed explanation panel, and polling notice (phone) | 390×844 |

### 1. Theme palette graph tokens (`viewer/pages/theme-palette.js`)

1. **Ensure `--accent-vis` meets 3.0:1 against `--accent-chip`:**
   In `deriveAccent(color, mode, surfaces, presetId)` (`viewer/pages/theme-palette.js:282`), add `chip` to the surface array passed to `accessible(accent, [...], 3, mode, surfaces['--ink'])` so `.open-child .open-child-bg` strokes always meet >= 3.0:1 against `--accent-chip` for every custom hex accent. The literal Default Dark early return at line 274 stays unchanged (`--accent-vis: #5b9dd9`).

2. **Emit graph-viewer CSS custom properties from `resolveTheme()`:**
   Add a pure helper `buildGraphVars(presetId, resolvedMode, effectiveAccent, surfaces, semantic, derived)` called inside `resolveTheme()` and merged into `vars`:

   - **Literal Default Dark special case** (`presetId === 'default' && resolvedMode === 'dark' && effectiveAccent === '#5b9dd9'`):
     Preserves every existing Default Dark graph color and opacity verbatim (except `needs-you` text, which uses `--bad-text: #e09a96` per Decision #5):
     - `--graph-stroke`: `#6b7280`
     - `--graph-node-bg`: `#21252c`
     - `--graph-node-selected-bg`: `#2b3140`
     - `--graph-child-bg`: `#2c3340`
     - `--graph-child-text`: `#5b9dd9`
     - `--graph-warn`: `#d8b45f`
     - `--graph-btn-hover`: `#2b3542`
     - `--graph-select-active-ink`: `#14161a`
     - `--graph-err-bg`: `#3a1f1f`
     - `--graph-err-ink`: `#f2d4d1`
     - `--graph-poll-bg`: `#2a2a1f`
     - `--graph-poll-line`: `#8a8a4a`
     - `--graph-poll-ink`: `#e6e4c8`
     - `--graph-marquee-bg`: `rgba(91, 157, 217, .12)`
     - `--graph-seq-opacity`: `.85`
     - `--graph-handle-opacity`: `.9`
     - `--graph-leader-opacity`: `.8`
     - `--graph-detail-shadow`: `rgba(0, 0, 0, .7)`
     - `--graph-status-in-progress`: `#5b9dd9`
     - `--graph-status-done`: `#4ea87b`
     - `--graph-group-border`: `#2a2f38`

   - **All other theme combinations** (Default Dark with a custom accent other than `#5b9dd9`, every non-default dark preset, and all six light presets with any accent):
     - `--graph-stroke`: `surfaces['--idle']`
     - `--graph-node-bg`: `resolvedMode === 'dark' ? surfaces['--panel-2'] : surfaces['--panel']`
     - `--graph-node-selected-bg`: `derived['--accent-soft']`
     - `--graph-child-bg`: `derived['--accent-chip']`
     - `--graph-child-text`: `derived['--accent-text']`
     - `--graph-warn`: `semantic['--warn']`
     - `--graph-btn-hover`: `surfaces['--line']`
     - `--graph-select-active-ink`: `derived['--accent-ink']`
     - `--graph-err-bg`: `semantic['--bad-bg']`
     - `--graph-err-ink`: `semantic['--bad-text']`
     - `--graph-poll-bg`: `semantic['--warn-bg']`
     - `--graph-poll-line`: `semantic['--warn-line']`
     - `--graph-poll-ink`: `semantic['--warn']`
     - `--graph-marquee-bg`: `` `rgba(${r}, ${g}, ${b}, 0.12)` `` where `[r, g, b] = rgb(derived['--accent'])`
     - `--graph-seq-opacity`: `'1'`
     - `--graph-handle-opacity`: `'1'`
     - `--graph-leader-opacity`: `'1'`
     - `--graph-detail-shadow`: `resolvedMode === 'dark' ? 'rgba(0, 0, 0, .7)' : 'rgba(0, 0, 0, .18)'`
     - `--graph-status-in-progress`: `derived['--accent-text']`
     - `--graph-status-done`: `semantic['--good-text']`
     - `--graph-group-border`: `resolvedMode === 'dark' ? surfaces['--line'] : surfaces['--line-2']`

   Why `1` opacity in non-Default-Dark modes: with extreme custom accents (such as `#ffffff` in Default Light), `--accent-vis` is tuned to >= 3.0:1 at full opacity; multiplying by `.9` (selected edge handle) or `.8` (detail leader) composites toward the light canvas and drops contrast below 3.0:1. Setting those opacities to `1` in all non-Default-Dark modes guarantees >= 3.0:1 while leaving Default Dark's `.85` / `.9` / `.8` untouched.

### 2. Graph viewer page (`viewer/index.html`)

1. **Synchronous pre-paint theme bootstrap:**
   Immediately before `<style>` in `<head>` (after `<link rel="icon" ...>`), load the two existing public theme scripts in the same order as `viewer/pages/picture.html`:
   ```html
   <script src="/wheelchair/assets/pages/theme-palette.js"></script>
   <script src="/wheelchair/assets/pages/theme.js"></script>
   ```
   This applies the cached `wc-theme-v1` theme synchronously before first paint (avoiding a dark flash on reload in light mode), sets `data-theme-mode`, `data-theme-preset`, and `color-scheme` on `document.documentElement`, and keeps both standalone `/wheelchair/?path=...` views and embedded Thread / aside / Picture iframes synced via `storage` events, OS `prefers-color-scheme` listeners, focus/pageshow, and 10 s hub polling.

2. **Complete `:root` fallback defaults for uncached first load:**
   Declare Default Dark fallback values in `:root` for every CSS custom property referenced in `viewer/index.html`'s stylesheet:
   - Base & semantic tokens: `--bg: #14161a`, `--panel: #1c1f25`, `--panel-2: #23262d`, `--line: #2a2f38`, `--line-2: #3a3f48`, `--ink: #e6e8ec`, `--dim: #8b929e`, `--idle: #6b7280`, `--accent: #5b9dd9`, `--accent-ink: #0e1114`, `--accent-hover: #a9cdf0`, `--accent-hover-ink: #0e1114`, `--accent-vis: #5b9dd9`, `--accent-text: #7fb4e6`, `--accent-soft: #1a2230`, `--accent-chip: #1f2b3a`, `--good: #4ea87b`, `--good-text: #8fd0ad`, `--warn: #d9a441`, `--warn-bg: #241f15`, `--warn-line: #5c4a24`, `--bad: #c4645f`, `--bad-text: #e09a96`, `--bad-bg: #2a1a19`.
   - Graph tokens: every `--graph-*` token listed in §1's literal Default Dark special case.
   - Keep `--success: #4ea87b` and `--danger: #c4645f` only if anything external relies on them, or replace internal references with `--good` / `--bad` / `--bad-text` as specified below (removing unused legacy aliases is fine once no rule references them).

3. **Flat selector specificity (no mode-scoped element rules):**
   Do **not** add `html[data-theme-mode="light"]` or `html[data-theme-preset=...]` prefixes to any element rule. Every element selector stays at its original specificity so `.node.selected .node-box` and `.node.run-status-* .node-box` keep their existing cascade order (`.node .node-box` < `.node.selected .node-box` = `.node.run-status-* .node-box`, with later status rules overriding selected stroke where both match).

4. **Tokenized CSS rules in `viewer/index.html`:**
   Update only the color/opacity declarations in `viewer/index.html`'s `<style>` block (leaving geometry, layout, spacing, and `[hidden]` untouched):
   - `#controls button:hover:not(:disabled)` → `background: var(--graph-btn-hover);`
   - `#select-toggle.active` → `background: var(--accent); color: var(--graph-select-active-ink); border-color: var(--accent);`
   - Add `#controls #select-toggle.active:hover:not(:disabled)` → `background: var(--accent-hover); color: var(--accent-hover-ink); border-color: var(--accent-hover);` (higher specificity than `#controls button:hover:not(:disabled)` so hovering the active Select button uses the contrast-checked accent hover pair instead of the inactive button hover).
   - `#error-banner` → `background: var(--graph-err-bg); border: 1px solid var(--bad); color: var(--graph-err-ink);`
   - `#poll-status` → `background: var(--graph-poll-bg); border: 1px solid var(--graph-poll-line); color: var(--graph-poll-ink);`
   - `.group-ref` → `text-decoration: underline dotted var(--accent-vis); cursor: pointer;`
   - `.node .node-box` → `fill: var(--graph-node-bg); stroke: var(--graph-stroke); stroke-width: 1.5;`
   - `.node .node-fork` → `fill: var(--graph-warn);`
   - `.node.selected .node-box` → `fill: var(--graph-node-selected-bg); stroke: var(--accent-vis); stroke-width: 2.5;`
   - `.open-child .open-child-bg` → `fill: var(--graph-child-bg); stroke: var(--accent-vis); stroke-width: 1;`
   - `.open-child .open-child-label` → `fill: var(--graph-child-text);`
   - `.status-tag.status-in-progress` → `fill: var(--graph-status-in-progress);`
   - `.status-tag.status-done` → `fill: var(--graph-status-done);`
   - `.status-tag.status-needs-you` → `fill: var(--bad-text); font-weight: 600;`
   - `.needs-text` → `fill: var(--bad-text);`
   - `.node.run-status-in-progress .node-box` → `stroke: var(--accent-vis); stroke-dasharray: 6 3;`
   - `.node.run-status-done .node-box` → `stroke: var(--good); stroke-width: 2;`
   - `.node.run-status-needs-you .node-box` → `stroke: var(--bad); stroke-width: 2.5; stroke-dasharray: 2 2;`
   - `.edge[data-kind="sequence"] .edge-line` → `stroke-dasharray: 3 3; opacity: var(--graph-seq-opacity);`
   - `.edge:hover .edge-handle, .edge.selected .edge-handle, .edge.label-hover .edge-handle` → `opacity: var(--graph-handle-opacity);`
   - `.edge.selected .edge-line` → `stroke: var(--accent-vis); stroke-width: 3;`
   - `.edge.selected .edge-handle` → `fill: var(--accent-vis);`
   - `.edge-label-bg` → `fill: var(--bg); stroke: var(--line); stroke-width: 1; cursor: pointer;`
   - `.group-region` → `fill: var(--accent); fill-opacity: .06; stroke: var(--graph-group-border); stroke-width: 1; pointer-events: none;`
   - `.group-region.group-region-hover` → `stroke: var(--accent-vis); stroke-width: 2;`
   - `.detail .detail-inferred` → `fill: var(--graph-warn); font-style: italic;`
   - `.detail.overlapping .detail-bg` → `stroke: var(--accent-vis); stroke-width: 2; filter: drop-shadow(0 2px 8px var(--graph-detail-shadow));`
   - `.detail-leader` → `stroke: var(--accent-vis); stroke-width: 1.5; stroke-dasharray: 2 3; opacity: var(--graph-leader-opacity); pointer-events: none;`
   - `#marquee` → `fill: var(--graph-marquee-bg); stroke: var(--accent-vis); stroke-width: 1; stroke-dasharray: 3 3;`
   - Arrowhead marker path in JS (`viewer/index.html:1256`) remains `fill="var(--graph-stroke)"`.

### 3. Graph PNG export (`viewer/pages/picture-export.js`)

1. `graphBackground(doc, svg)` and `graphCanvas(doc)` (`viewer/pages/picture-export.js:34-87`) keep their existing synchronous iframe-owned capture: read `view.getComputedStyle(svg).backgroundColor` (falling back to iframe `:root` `--bg`, then `#14161a`) and inline `STYLES` from `view.getComputedStyle(src)` for every SVG descendant (including `<marker><path>`). Because both background and SVG computed styles are captured synchronously from the graph iframe's own document, the exported PNG always matches the graph iframe's active theme even if a live theme update lands between parent and iframe polls.
2. Update the comment at `viewer/pages/picture-export.js:35-36` so it reflects that the graph iframe owns its own themed document rather than saying the graph stays on a separate dark palette.

### 4. Tests

1. **Unit tests (`viewer/test/theme.test.js`):**
   - Assert every `--graph-*` token is present in `resolveTheme().vars` across all 6 presets × `dark`/`light` × all 13 `edges` accents.
   - Assert literal Default Dark (`default`, `dark`, `null` and `#5b9dd9`) matches every Default Dark `--graph-*` value and opacity (`.85`, `.9`, `.8`).
   - Assert Default Dark with a custom accent (`#ffffff`, `#000000`, `#10b981`) does not take the literal Default Dark special case (uses computed `--graph-marquee-bg` and `1` opacities).
   - Assert WCAG 2.1 contrast across all 6 presets × `dark`/`light` × all 13 `edges` accents:
     - `--ink`, `--dim`, `--graph-warn`, `--graph-status-in-progress`, `--graph-status-done`, `--bad-text` >= 4.5:1 on `--graph-node-bg`.
     - `--graph-child-text` >= 4.5:1 on `--graph-child-bg` for every combination except literal Default Dark (where `#5b9dd9` on `#2c3340` is preserved verbatim).
     - `--accent-vis` >= 3.0:1 on `--bg`, `--graph-node-bg`, `--graph-node-selected-bg`, `--graph-child-bg`, and `--panel`.
     - `--ink` >= 4.5:1 on `--graph-btn-hover`; `--graph-select-active-ink` >= 4.5:1 on `--accent`; `--accent-hover-ink` >= 4.5:1 on `--accent-hover`.
     - `--graph-err-ink` >= 4.5:1 on `--graph-err-bg`; `--graph-poll-ink` >= 4.5:1 on `--graph-poll-bg`.
     - `--graph-stroke`, `--good`, `--bad` >= 3.0:1 on `--bg` and `--graph-node-bg`.

2. **Browser tests (`viewer/test/theme-rendering.spec.js` — runs in both Chromium and Firefox via `viewer/test/firefox-specs.js`):**
   - Update the existing light Picture + graph PNG export test (`viewer/test/theme-rendering.spec.js:472`) so it asserts:
     - The embedded graph iframe on a light-mode Picture page renders with the saved light theme (`data-theme-mode="light"`, light `--bg` on `svg#canvas`, `--panel` node fill, `--accent-vis` selection/edge/handle/leader strokes, `opacity: 1` on selected edge handle and detail leader, `--bad-text` on `needs-you`, and selected/run-status stroke priority intact).
     - Exporting the graph PNG paints the light theme's `--bg` canvas background and light node artwork (pixel check).
   - Verify Default Dark graph rendering preserves exact Default Dark colors (`#21252c` node fill, `#2b3140` selected node fill, `#2c3340` child badge fill, `#d8b45f` fork/inferred amber, `.85`/`.9`/`.8` opacities) and uses `#e09a96` (`--bad-text`) for `needs-you` text.
   - Verify Default Light with `#ffffff` and `#000000` custom accents keeps selected node stroke, selected edge + handle (`opacity: 1`), detail leader (`opacity: 1`), and `#select-toggle.active` + `:hover` at >= 3.0:1 (non-text) / >= 4.5:1 (text).
   - Verify standalone `/wheelchair/?path=...` pre-paint bootstrap avoids a dark flash on reload in light mode, uncached first load with empty `localStorage` and blocked `/api/settings/theme` falls back cleanly to Default Dark `:root` tokens, and saving a new theme updates an open graph viewer and its subsequent PNG export without reload.

### 5. Non-goals

- No changes to main app pages (`app.css`, `thread.css`, `views.css`, etc.), Settings theme editor, `viewer/doc.html`, `viewer/signin.html`, or embedded xterm terminal.
- No new theme presets, typography, layout density, or corner-radius controls.
- No changes to graph layout geometry, editing interactions, favicon, or server-side graph validation.

### 6. Validation commands

```bash
node --test viewer/test/theme.test.js
npm --prefix viewer run test:browser -- test/theme-rendering.spec.js test/app-picture-download.spec.js test/browser.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** *(pending Round 1 reviewer results)*

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| §3.1 Synchronous iframe-owned graph PNG export (`graphBackground`, `graphCanvas`) | pre-existing | `viewer/pages/picture-export.js:34-87` | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-28 — Plan created after `IDEA.md` confirmed and `MAP.md` / `docs/maps/graph-viewer-theme.md` completed.
- 2026-11-28 — Open questions Q1, overlap with 28980f4e8feb, and Q2 (mockups) settled; Spec finalized and moved to `ready-for-review`.

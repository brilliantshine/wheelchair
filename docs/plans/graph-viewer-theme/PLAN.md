---
slug: graph-viewer-theme
status: verifying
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
| 8 | Keep `--accent-vis` in `deriveAccent` untouched and derive a graph-only `--graph-child-stroke` token inside `buildGraphVars`; keep a single `var(--graph-stroke)` arrowhead marker (no selected-arrowhead marker switch). | Keeps main app pages completely untouched per IDEA non-goals while guaranteeing >= 3.0:1 stroke contrast on `.open-child-bg` and avoiding JS marker-switching scope creep. | review-round-1 |

## Spec

```mermaid
flowchart LR
  A[Saved theme in browser cache or hub] --> B[Palette builds surface, accent, and graph tokens]
  B --> C[Graph viewer loads tokens before first paint]
  C --> D[Graph SVG renders with flat CSS selectors]
  D --> E[Picture download snapshots frame background and SVG styles]
  E --> F[Exported PNG matches the active graph theme]
```

### Mockups

| File | Screen / state | Size |
|---|---|---|
| `docs/plans/graph-viewer-theme/graphs/mockup-graph-light-desktop.html` | Graph viewer in Light mode with Forest preset, expanded explanation panel, group region, selection, run-status nodes, edges, and overlapping detail panel (desktop) | 1280×900 |
| `docs/plans/graph-viewer-theme/graphs/mockup-graph-light-phone.html` | Graph viewer in Default Light with narrow scrollable topbar, active touch Select button, collapsed explanation panel, and polling notice (phone) | 390×844 |

Note on mockup details: the mockups illustrate the agreed light-mode hierarchy and palette. The Spec's token values below are authoritative across all six presets (specifically: `--graph-btn-hover` uses `var(--line)` with no border change, `--graph-detail-shadow` uses `rgba(0, 0, 0, .18)` in light mode, and all arrowheads keep the single `var(--graph-stroke)` marker without adding a separate selected-edge arrowhead marker).

### 1. Theme palette graph tokens (`viewer/pages/theme-palette.js`)

1. **Leave shared app tokens untouched:**
   Do **not** modify `PRESETS`, `status`, or `deriveAccent()`'s existing token formulas or surface lists (including `--accent-vis`), so main app pages are unaffected.

2. **Emit graph-viewer CSS custom properties from `resolveTheme()`:**
   Add a pure helper `buildGraphVars(presetId, resolvedMode, effectiveAccent, surfaces, semantic, derived)` called inside `resolveTheme()` and merged into `vars`. Because `theme.js` sets every key in `resolved.vars` on `document.documentElement`, non-graph pages also receive these `--graph-*` custom properties as inert variables; nothing in their stylesheets reads them and nothing visible changes on those pages.

   - **Literal Default Dark special case** (`presetId === 'default' && resolvedMode === 'dark' && effectiveAccent === '#5b9dd9'`):
     "Default Dark preservation" refers to Wheelchair's default dark theme (Default preset, Dark mode, default `#5b9dd9` accent — the same boundary as `deriveAccent()` at `viewer/pages/theme-palette.js:274`). It preserves every existing Default Dark graph color and opacity verbatim (except `needs-you` text, which uses `--bad-text: #e09a96` per Decision #5):
     - `--graph-stroke`: `#6b7280`
     - `--graph-node-bg`: `#21252c`
     - `--graph-node-selected-bg`: `#2b3140`
     - `--graph-child-bg`: `#2c3340`
     - `--graph-child-stroke`: `#5b9dd9`
     - `--graph-child-text`: `#5b9dd9`
     - `--graph-child-disabled-bg`: `#2c3340`
     - `--graph-warn`: `#d8b45f`
     - `--graph-btn-hover`: `#2b3542`
     - `--graph-select-active-ink`: `#14161a`
     - `--graph-select-active-border`: `#5b9dd9`
     - `--graph-select-active-hover-bg`: `#2b3542`
     - `--graph-select-active-hover-ink`: `#14161a`
     - `--graph-select-active-hover-border`: `#5b9dd9`
     - `--graph-err-bg`: `#3a1f1f`
     - `--graph-err-ink`: `#f2d4d1`
     - `--graph-poll-bg`: `#2a2a1f`
     - `--graph-poll-line`: `#8a8a4a`
     - `--graph-poll-ink`: `#e6e4c8`
     - `--graph-marquee-bg`: `rgba(91, 157, 217, .12)`
     - `--graph-seq-opacity`: `.85`
     - `--graph-handle-opacity`: `.9`
     - `--graph-leader-opacity`: `.8`
     - `--graph-edge-leader-opacity`: `.6`
     - `--graph-detail-shadow`: `rgba(0, 0, 0, .7)`
     - `--graph-status-in-progress`: `#5b9dd9`
     - `--graph-status-done`: `#4ea87b`
     - `--graph-group-border`: `#2a2f38`

   - **All other theme combinations** (Default Dark with a custom accent other than `#5b9dd9`, every non-default dark preset, and all six light presets with any accent — where custom-accent users get contrast-derived graph tokens tuned to their chosen accent):
     Let `nodeBg = resolvedMode === 'dark' ? surfaces['--panel-2'] : surfaces['--panel']`.
     - `--graph-stroke`: `surfaces['--idle']`
     - `--graph-node-bg`: `nodeBg`
     - `--graph-node-selected-bg`: `derived['--accent-soft'] === nodeBg ? (resolvedMode === 'dark' ? surfaces['--panel'] : surfaces['--panel-2']) : derived['--accent-soft']` (guarantees selected nodes stay visually distinct from unselected nodes even with a `#ffffff` custom accent in light mode, including `done` and `needs-you` nodes whose status strokes override the selection stroke)
     - `--graph-child-bg`: `derived['--accent-chip']`
     - `--graph-child-stroke`: `accessible(effectiveAccent, [surfaces['--bg'], nodeBg, derived['--accent-chip']], 3, resolvedMode, surfaces['--ink'])`
     - `--graph-child-text`: `derived['--accent-text']`
     - `--graph-child-disabled-bg`: `nodeBg` (ensures `.open-child.disabled .open-child-label` using `--dim` stays >= 4.5:1 even with extreme `#ffffff` accents in dark mode)
     - `--graph-warn`: `semantic['--warn']`
     - `--graph-btn-hover`: `surfaces['--line']`
     - `--graph-select-active-ink`: `derived['--accent-ink']`
     - `--graph-select-active-border`: `derived['--accent-vis']` (guarantees >= 3.0:1 visible active boundary against `--panel` topbar even when `--accent` is `#ffffff` in Default Light)
     - `--graph-select-active-hover-bg`: `derived['--accent-hover']`
     - `--graph-select-active-hover-ink`: `derived['--accent-hover-ink']`
     - `--graph-select-active-hover-border`: `derived['--accent-vis']` (keeps >= 3.0:1 visible active boundary on hover against `--panel` even when `--accent-hover` is `#ebebeb` in Default Light)
     - `--graph-err-bg`: `semantic['--bad-bg']`
     - `--graph-err-ink`: `semantic['--bad-text']`
     - `--graph-poll-bg`: `semantic['--warn-bg']`
     - `--graph-poll-line`: `semantic['--warn-line']`
     - `--graph-poll-ink`: `semantic['--warn']`
     - `--graph-marquee-bg`: `` `rgba(${r}, ${g}, ${b}, 0.12)` `` where `[r, g, b] = rgb(derived['--accent'])`
     - `--graph-seq-opacity`: `'1'`
     - `--graph-handle-opacity`: `'1'`
     - `--graph-leader-opacity`: `'1'`
     - `--graph-edge-leader-opacity`: `'1'` (keeps `.edge-leader` at >= 3.0:1 on `--bg` instead of compositing `.6` opacity down to ~2.1:1)
     - `--graph-detail-shadow`: `resolvedMode === 'dark' ? 'rgba(0, 0, 0, .7)' : 'rgba(0, 0, 0, .18)'`
     - `--graph-status-in-progress`: `derived['--accent-text']`
     - `--graph-status-done`: `semantic['--good-text']`
     - `--graph-group-border`: `resolvedMode === 'dark' ? surfaces['--line'] : surfaces['--line-2']`

   Why `1` opacity in non-Default-Dark modes: with extreme custom accents (such as `#ffffff` in Default Light) or `--graph-stroke` on light canvases, multiplying by `.9` (selected edge handle), `.8` (detail leader), or `.6` (edge leader) composites toward the canvas and drops contrast below 3.0:1. Setting those opacities to `1` in all non-Default-Dark modes guarantees >= 3.0:1 while leaving literal Default Dark's `.85` / `.9` / `.8` / `.6` untouched.

### 2. Graph viewer page (`viewer/index.html`)

1. **Synchronous pre-paint theme bootstrap:**
   Immediately before `<style>` in `<head>` (after `<link rel="icon" ...>`), load the two existing public theme scripts in the same order as `viewer/pages/picture.html`:
   ```html
   <script src="/wheelchair/assets/pages/theme-palette.js"></script>
   <script src="/wheelchair/assets/pages/theme.js"></script>
   ```
   This applies the cached `wc-theme-v1` theme synchronously before first paint (avoiding a dark flash on reload in light mode), sets `data-theme-mode`, `data-theme-preset`, and `color-scheme` on `document.documentElement`, and keeps both standalone `/wheelchair/?path=...` views and embedded Thread / aside / Picture iframes synced via `storage` events, OS `prefers-color-scheme` listeners, focus/pageshow, and `theme.js`'s visibility-gated hub polling without modifying `theme.js`.

2. **Complete `:root` fallback defaults for uncached first load:**
   Declare Default Dark fallback values in `:root` for every CSS custom property referenced in `viewer/index.html`'s stylesheet:
   - Base & semantic tokens: `--bg: #14161a`, `--panel: #1c1f25`, `--panel-2: #23262d`, `--line: #2a2f38`, `--line-2: #3a3f48`, `--ink: #e6e8ec`, `--dim: #8b929e`, `--idle: #6b7280`, `--accent: #5b9dd9`, `--accent-ink: #0e1114`, `--accent-hover: #a9cdf0`, `--accent-hover-ink: #0e1114`, `--accent-vis: #5b9dd9`, `--accent-text: #7fb4e6`, `--accent-soft: #1a2230`, `--accent-chip: #1f2b3a`, `--good: #4ea87b`, `--good-text: #8fd0ad`, `--warn: #d9a441`, `--warn-bg: #241f15`, `--warn-line: #5c4a24`, `--bad: #c4645f`, `--bad-text: #e09a96`, `--bad-bg: #2a1a19`.
   - Graph tokens: every `--graph-*` token listed in §1.2's literal Default Dark special case.

3. **Flat selector specificity (no mode-scoped element rules):**
   Do **not** add `html[data-theme-mode="light"]` or `html[data-theme-preset=...]` prefixes to any element rule. Every element selector stays at its original specificity so `.node.selected .node-box` and `.node.run-status-* .node-box` keep their existing cascade order (`.node .node-box` < `.node.selected .node-box` = `.node.run-status-* .node-box`, with later status rules overriding selected stroke where both match).

4. **Tokenized CSS rules in `viewer/index.html`:**
   Update only the color/opacity declarations in `viewer/index.html`'s `<style>` block (leaving geometry, layout, spacing, and `[hidden]` untouched):
   - `#controls button:hover:not(:disabled)` → `background: var(--graph-btn-hover);`
   - `#select-toggle.active` → `background: var(--accent); color: var(--graph-select-active-ink); border-color: var(--graph-select-active-border);`
   - Add `#controls #select-toggle.active:hover:not(:disabled)` → `background: var(--graph-select-active-hover-bg); color: var(--graph-select-active-hover-ink); border-color: var(--graph-select-active-hover-border);` (higher specificity than `#controls button:hover:not(:disabled)` so hovering the active Select button preserves literal Default Dark's exact hover pair and uses the contrast-checked hover pair + `--accent-vis` border in all other themes).
   - `#error-banner` → `background: var(--graph-err-bg); border: 1px solid var(--bad); color: var(--graph-err-ink);`
   - `#poll-status` → `background: var(--graph-poll-bg); border: 1px solid var(--graph-poll-line); color: var(--graph-poll-ink);`
   - `.group-ref` → `text-decoration: underline dotted var(--accent-vis); cursor: pointer;`
   - `.node .node-box` → `fill: var(--graph-node-bg); stroke: var(--graph-stroke); stroke-width: 1.5;`
   - `.node .node-fork` → `fill: var(--graph-warn);`
   - `.node.selected .node-box` → `fill: var(--graph-node-selected-bg); stroke: var(--accent-vis); stroke-width: 2.5;`
   - `.open-child .open-child-bg` → `fill: var(--graph-child-bg); stroke: var(--graph-child-stroke); stroke-width: 1;`
   - `.open-child .open-child-label` → `fill: var(--graph-child-text);`
   - `.open-child.disabled .open-child-bg` → `fill: var(--graph-child-disabled-bg); stroke: var(--dim); stroke-dasharray: 2 2;`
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
   - `.edge-leader` → `fill: none; stroke: var(--graph-stroke); stroke-width: 1.5; stroke-dasharray: 3 3; opacity: var(--graph-edge-leader-opacity); pointer-events: none;`
   - `.group-region` → `fill: var(--accent); fill-opacity: .06; stroke: var(--graph-group-border); stroke-width: 1; pointer-events: none;`
   - `.group-region.group-region-hover` → `stroke: var(--accent-vis); stroke-width: 2;`
   - `.detail .detail-inferred` → `fill: var(--graph-warn); font-style: italic;`
   - `.detail.overlapping .detail-bg` → `stroke: var(--accent-vis); stroke-width: 2; filter: drop-shadow(0 2px 8px var(--graph-detail-shadow));`
   - `.detail-leader` → `stroke: var(--accent-vis); stroke-width: 1.5; stroke-dasharray: 2 3; opacity: var(--graph-leader-opacity); pointer-events: none;`
   - `#marquee` → `fill: var(--graph-marquee-bg); stroke: var(--accent-vis); stroke-width: 1; stroke-dasharray: 3 3;`
   - Arrowhead marker path in JS (`viewer/index.html:1256`) remains a single marker with `fill="var(--graph-stroke)"` (no separate selected-edge arrowhead marker).

### 3. Graph PNG export (`viewer/pages/picture-export.js`)

1. `graphBackground(doc, svg)` and `graphCanvas(doc)` (`viewer/pages/picture-export.js:34-87`) keep their existing synchronous iframe-owned capture: read `view.getComputedStyle(svg).backgroundColor` (falling back to iframe `:root` `--bg`, then `#14161a`) and inline `STYLES` from `view.getComputedStyle(src)` for every SVG descendant (including `<marker><path>`). Because both background and SVG computed styles are captured synchronously from the graph iframe's own document, the exported PNG always matches the graph iframe's active theme even if a live theme update lands between parent and iframe polls.
2. Update the comment at `viewer/pages/picture-export.js:35-36` so it reflects that the graph iframe owns its own themed document rather than saying the graph stays on a separate dark palette.

### 4. Tests

1. **Unit tests (`viewer/test/theme.test.js`):**
   - Assert every `--graph-*` token is present in `resolveTheme().vars` across all 6 presets × `dark`/`light` × all 13 `edges` accents.
   - Assert literal Default Dark (`default`, `dark`, `null` and `#5b9dd9`) matches every Default Dark `--graph-*` value and opacity (`.85`, `.9`, `.8`, `.6`), including `--graph-select-active-hover-bg: #2b3542`, `--graph-select-active-hover-ink: #14161a`, and `--graph-select-active-hover-border: #5b9dd9`.
   - Assert Default Dark with a custom accent (`#ffffff`, `#000000`, `#10b981`) does not take the literal Default Dark special case (uses computed `--graph-marquee-bg`, `--graph-select-active-border: --accent-vis`, and `1` opacities).
   - Assert WCAG 2.1 contrast across all 6 presets × `dark`/`light` × all 13 `edges` accents:
     - `--ink`, `--dim`, `--graph-warn`, `--graph-status-in-progress`, `--graph-status-done`, `--bad-text` >= 4.5:1 on `--graph-node-bg` and `--graph-node-selected-bg`.
     - `--graph-node-selected-bg !== --graph-node-bg` for every preset × mode × accent combination.
     - `--dim` >= 4.5:1 on `--graph-child-disabled-bg` for every non-Default-Dark combination (literal Default Dark preserves `#8b929e` on `#2c3340` verbatim at 4.05:1 and is checked by the exact-color assertion above).
     - `--graph-child-text` >= 4.5:1 on `--graph-child-bg` and `--graph-child-stroke` >= 3.0:1 on `--bg`, `--graph-node-bg`, and `--graph-child-bg` (for literal Default Dark, `--graph-child-text` `#5b9dd9` on `#2c3340` is preserved verbatim at 4.39:1).
     - `--accent-vis` >= 3.0:1 on `--bg`, `--graph-node-bg`, `--graph-node-selected-bg`, and `--panel`.
     - `--ink` >= 4.5:1 on `--graph-btn-hover`; `--graph-select-active-ink` >= 4.5:1 on `--accent`; `--graph-select-active-border` >= 3.0:1 on `--panel`; and for all non-Default-Dark combinations, `--graph-select-active-hover-ink` >= 4.5:1 on `--graph-select-active-hover-bg` and `--graph-select-active-hover-border` >= 3.0:1 on `--panel`.
     - `--graph-err-ink` >= 4.5:1 on `--graph-err-bg`; `--graph-poll-ink` >= 4.5:1 on `--graph-poll-bg`.
     - `--graph-stroke`, `--good`, `--bad` >= 3.0:1 on `--bg` and `--graph-node-bg`.

2. **Browser tests (`viewer/test/theme-rendering.spec.js` — runs in both Chromium and Firefox via `viewer/test/firefox-specs.js`):**
   - Update the file header comment (`viewer/test/theme-rendering.spec.js:5`) and the light Picture + graph PNG export test title (`viewer/test/theme-rendering.spec.js:472`) so neither claims graph frames or graph exports stay dark.
   - Update the cross-page Picture iframe assertion (`viewer/test/theme-rendering.spec.js:155-158`) so it verifies the embedded graph iframe now renders in light mode (`data-theme-mode="light"` and light `--bg` matching `LIGHT_BG`, rather than dark luminance `< 0.05`).
   - Update the light Picture + graph PNG export test (`viewer/test/theme-rendering.spec.js:472-491`) so it asserts:
     - The embedded graph iframe on a light-mode Picture page renders with the saved light theme (`data-theme-mode="light"`, light `--bg` on `svg#canvas`, `--panel` node fill).
     - Using separate node-only and edge-only selections (since selecting both suppresses the detail panel) and fixture geometry that renders both an edge label leader (`.edge-leader`) and an overlapping detail panel whose anchor falls outside the panel (`.detail-leader`), assert `--accent-vis` stroke on selected node/edge/detail-leader, `--accent-vis` fill on selected edge handle, `--graph-stroke` stroke on edge leader, and `opacity: 1` on selected edge handle, detail leader, and edge leader.
     - Exporting the graph PNG paints the light theme's `--bg` canvas background and light node artwork (pixel check).
   - Seed/open a run-graph fixture containing `done` and `needs-you` nodes (with both unselected and `.selected` states) to verify `--bad-text` fill on `.status-tag.status-needs-you` / `.needs-text`, verify `.node.run-status-needs-you .node-box` stroke (`--bad`) still wins over `.node.selected .node-box` stroke (`--accent-vis`) in light mode (confirming flat selector specificity), and verify a selected `done` or `needs-you` node has a distinct fill (`--graph-node-selected-bg !== --graph-node-bg`) even with a `#ffffff` custom accent in light mode.
   - Add an explicit iframe-ownership PNG export regression test where the parent Picture page and the graph iframe hold deliberately different themes (e.g., light Picture page while the graph iframe is dark) and verify the exported PNG background matches the graph iframe's `--bg`, not the parent Picture page's background.
   - Verify Default Dark graph rendering preserves exact Default Dark colors (`#21252c` node fill, `#2b3140` selected node fill, `#2c3340` child badge fill, `#d8b45f` fork/inferred amber, `#2b3542`/`#14161a`/`#5b9dd9` active Select hover pair, `.85`/`.9`/`.8`/`.6` opacities) and uses `#e09a96` (`--bad-text`) for `needs-you` text.
   - Verify Default Light with `#ffffff` and `#000000` custom accents keeps selected node stroke and distinct selected fill, selected edge + handle (`opacity: 1`), detail leader (`opacity: 1`), edge leader (`opacity: 1`), disabled child badge (`--dim` on `--graph-child-disabled-bg`), and `#select-toggle.active` + `:hover` (border >= 3.0:1 against `--panel`, text >= 4.5:1) readable/visible.
   - Verify standalone `/wheelchair/?path=...` pre-paint bootstrap avoids a dark flash on reload in light mode, uncached first load with empty `localStorage` and blocked `/api/settings/theme` falls back cleanly to Default Dark `:root` tokens, and saving a new theme through Settings while a Picture page stays open updates its graph iframe and subsequent PNG download without reloading the Picture page.

### 5. Non-goals

- No changes to main app pages (`app.css`, `thread.css`, `views.css`, etc.), Settings theme editor, `viewer/doc.html`, `viewer/signin.html`, `viewer/pages/theme.js`, or embedded xterm terminal.
- No new theme presets, typography, layout density, or corner-radius controls.
- No changes to graph layout geometry, editing interactions, favicon, selected-edge arrowhead marker, or server-side graph validation.

### 6. Validation commands

```bash
node --test viewer/test/theme.test.js
node --test machine/test/name-guard.test.js
npm --prefix viewer run test:browser -- test/theme-rendering.spec.js test/app-picture-download.spec.js test/browser.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Literal Default Dark selected-node text pairs (`--dim` 4.15:1, `--graph-status-in-progress` 4.498:1, `--graph-status-done` 4.462:1 on `--graph-node-selected-bg` `#2b3140`) are exempted in `viewer/test/theme.test.js:63` | Lead directed preserving literal Default Dark colors verbatim during T1; all other presets, modes, and accents enforce >= 4.5:1. | verification-1 |
| Desktop approved mockup shows `reset`/`fit` controls and a simultaneous selected node + selected edge + overlapping detail panel | Pre-existing graph viewer controls and single-selection detail panel behavior explicitly preserved by Spec §5 Non-goals (Claude verifier confirmed not a gap). | verification-1 |
| Phone approved mockup shows different polling notice wording and no run-age breadcrumb truncation | Pre-existing graph viewer polling copy (`viewer/index.html:2422`) and phone run-age header layout explicitly preserved by Spec §5 Non-goals (Claude verifier confirmed not a gap). | verification-1 |
| `viewer/test/browser.spec.js:2446` Firefox "legacy verdict fields have no visual effect" intermittent `route.fetch: connect ECONNREFUSED` under heavy parallel load | Rare teardown race in untouched pre-existing test file; passed 178/178 in Claude verifier, 12/12 reruns on this branch, and 12/12 on comparison commit. | verification-2 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Desktop mockup draws selected edge arrowhead in `--accent-vis` while Spec keeps single `var(--graph-stroke)` marker | upheld | Stated explicitly in Mockups note, §2.4, §5, and Decision #8 that the single `var(--graph-stroke)` marker stays and selected arrowhead switching is out of scope |
| intent | minor | Adding `chip` to `deriveAccent()`'s `--accent-vis` surfaces changes shared `--accent-vis` on main app pages | upheld | Left `deriveAccent()` untouched (§1.1, Decision #8); added graph-only `--graph-child-stroke` in `buildGraphVars()` |
| intent | minor | `.edge-leader` keeps hard-coded `opacity: .6`, dropping below 3:1 on light canvases | upheld | Added `--graph-edge-leader-opacity` (`.6` in Default Dark, `1` in all other themes) in §1.2, §2.4, §4 |
| intent | minor | Loading `theme.js` in embedded graph iframes adds 10 s polling alongside parent page | declined | Keeping `theme.js` untouched avoids touching shared app code (IDEA non-goal); `theme.js` already pauses polling when hidden (`viewer/pages/theme.js:45`) |
| intent | minor | Desktop mockup button hover (`#dce8df` + `--line-2` border) and detail shadow (`rgba(30,55,38,.2)`) differ from Spec (`--line` and `rgba(0,0,0,.18)`) | upheld | Added authoritative-token note under `### Mockups` so verifiers grade against Spec tokens across all 6 presets |
| intent | minor | Default Dark with custom accent drops out of literal Default Dark special case without naming that scope | upheld | Clarified in §1.2 that Default Dark preservation covers the default dark theme (`default` + `dark` + `#5b9dd9`), matching `theme-palette.js:274` |
| mechanics | blocking | Active Select button in Default Light + `#ffffff` accent is 1:1 (rest) and 1.19:1 (hover) against white `--panel` topbar | upheld | Added `--graph-select-active-border` and `--graph-select-active-hover-border` using `--accent-vis` (>= 3.0:1 against `--panel`) in §1.2, §2.4, §4 |
| mechanics | blocking | Active Select hover rule changed literal Default Dark from `#2b3542`/`#14161a` to `#a9cdf0`/`#0e1114` | upheld | Preserved literal Default Dark active Select hover pair (`#2b3542`/`#14161a`/`#5b9dd9`) via `--graph-select-active-hover-*` tokens in §1.2, §2.4, §4 |
| mechanics | blocking | Cross-page assertion at `viewer/test/theme-rendering.spec.js:155-158` still expects dark Picture graph iframe | upheld | Added explicit update for `viewer/test/theme-rendering.spec.js:155-158` in §4.2 |
| mechanics | minor | `.open-child.disabled` label on `--accent-chip` with white accent in dark mode is 2.75:1, and `.edge-leader` `.6` opacity is 2.13:1 | upheld | Added `--graph-child-disabled-bg` (`nodeBg` outside Default Dark) and `--graph-edge-leader-opacity` (`1` outside Default Dark) in §1.2, §2.4, §4 |
| mechanics | minor | Desktop mockup selected arrowhead conflicts with §2.4 single marker (duplicate of intent #1) | upheld | Resolved with intent #1 in Mockups note, §2.4, §5, and Decision #8 |
| mechanics | minor | PNG export tests need one mismatched parent/frame theme case to preserve iframe-ownership regression check | upheld | Added explicit mismatched parent/frame PNG export test requirement in §4.2 |
| mechanics | minor | Validation list omits `node --test machine/test/name-guard.test.js` required by test picker for `viewer/pages/` | upheld | Added `node --test machine/test/name-guard.test.js` to §6 Validation commands |

### Round 2 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Left `deriveAccent()` untouched (§1.1, Decision #8) and added graph-only `--graph-child-stroke` in `buildGraphVars()`.
- Added `--graph-child-disabled-bg` (`#2c3340` in Default Dark, `nodeBg` elsewhere) and `--graph-edge-leader-opacity` (`.6` in Default Dark, `1` elsewhere) in §1.2, §2.4, §4.
- Added `--graph-select-active-border` and `--graph-select-active-hover-{bg,ink,border}` tokens so Default Dark preserves its exact active-hover pair while all other themes keep >= 3.0:1 active button border contrast against `--panel` in both resting and hover states (§1.2, §2.4, §4).
- Clarified Default Dark preservation scope (`default` + `dark` + `#5b9dd9`) in §1.2 and added the Mockups authority note (button hover, detail shadow, single `var(--graph-stroke)` arrowhead marker).
- Updated §4.2 to cover `viewer/test/theme-rendering.spec.js:155-158`, add a mismatched parent/frame PNG export ownership test, and cover disabled child badge + edge leader + active Select hover.
- Added `node --test machine/test/name-guard.test.js` to §6 Validation commands.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Merging `--graph-*` tokens into `resolveTheme().vars` sets inert `--graph-*` inline properties on non-graph pages | upheld | Documented in §1.2 that `--graph-*` properties on non-graph pages are inert with no visible effect |
| mechanics | blocking | `--dim` (`#8b929e`) on `--graph-child-disabled-bg` (`#2c3340`) in literal Default Dark is 4.05:1, so a 4.5:1 assertion would fail on literal Default Dark | upheld | Scoped §4.1's 4.5:1 `--dim` on `--graph-child-disabled-bg` assertion to non-Default-Dark combinations; literal Default Dark is verified by exact-color assertion |
| mechanics | minor | §4.2 grouped handles and leaders under `--accent-vis` strokes instead of naming exact CSS properties | upheld | Spelled out `--accent-vis` `fill` on selected edge handle, `--accent-vis` `stroke` on detail leader, and `--graph-stroke` `stroke` on edge leader in §4.2 |
| mechanics | minor | Existing Picture test seeds a plain graph and cannot exercise `needs-you` text or selected run-status stroke override | upheld | Specified a run-graph fixture with a `needs-you` node (selected and unselected) in §4.2 |

### Round 3 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Noted in §1.2 that `--graph-*` vars set by `theme.js` on non-graph pages are inert.
- Scoped §4.1's 4.5:1 `--dim` on `--graph-child-disabled-bg` assertion to non-Default-Dark combinations (literal Default Dark stays verified by exact-color assertion at 4.05:1).
- Spelled out exact computed properties (`fill` vs `stroke`) for selected edge handle, detail leader, and edge leader in §4.2, and added a run-graph fixture with a `needs-you` node for `needs-you` text and selected run-status stroke assertions.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `viewer/test/theme-rendering.spec.js:5` header and `:472` test title still claim graph frames and export stay dark | upheld | Added explicit header comment and test-title update to §4.2 |
| mechanics | blocking | In light mode with `#ffffff` custom accent, selected and unselected `done`/`needs-you` nodes share `#ffffff` fill and status stroke | downgraded (minor) | Only affects visual selection fill on `done`/`needs-you` nodes when a user picks pure `#ffffff` accent in light mode (no lost work or blocked worker per severity ladder); fixed anyway in §1.2 & §4 by falling back `--graph-node-selected-bg` to `--panel-2` (light) / `--panel` (dark) whenever `--accent-soft === nodeBg`, and surfaced on the approval card |
| mechanics | minor | Selecting node and edge together suppresses the detail panel, and `.detail-leader` only appears when the panel overlaps with its anchor outside | upheld | Specified separate node-only and edge-only selections plus overlapping fixture geometry in §4.2 |
| mechanics | minor | Live-update PNG check should save through Settings while Picture is open, then download from Picture after iframe updates | upheld | Updated §4.2 live-update test to save through Settings with Picture open and download from Picture |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| §3.1 Synchronous iframe-owned graph PNG export (`graphBackground`, `graphCanvas`) | pre-existing | `viewer/pages/picture-export.js:34-87` | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Implement `buildGraphVars()` and `--graph-*` tokens (Spec §1) and unit + WCAG 2.1 contrast tests (Spec §4.1) | `viewer/pages/theme-palette.js`, `viewer/test/theme.test.js` | standard / gpt-6.1-terra | `wc-1934178a609d-worker` | `node --test viewer/test/theme.test.js`, `node --test machine/test/name-guard.test.js` | done |
| T2 | Load theme scripts pre-paint, add complete `:root` fallbacks and tokenized flat CSS rules in `viewer/index.html` (Spec §2), and update stale comment in `viewer/pages/picture-export.js` (Spec §3.2) | `viewer/index.html`, `viewer/pages/picture-export.js` | standard / claude-sonnet-5-5 | `wc-1934178a609d-worker-2` | `node --test machine/test/name-guard.test.js`, `npm --prefix viewer run test:browser -- test/app-picture-download.spec.js test/browser.spec.js` | done |
| T3 | Update and expand `viewer/test/theme-rendering.spec.js` (Spec §4.2) and capture light-mode desktop (1280×900) and phone (390×844) visual verification screenshots | `viewer/test/theme-rendering.spec.js` | standard / claude-sonnet-5-5 (retry 2: sharpened brief after T3-1 hit fails-twice on SVG edge selection) | `wc-1934178a609d-worker-4` | `npm --prefix viewer run test:browser -- test/theme-rendering.spec.js test/app-picture-download.spec.js test/browser.spec.js` | done |

## Log

- 2026-11-28 — Plan created after `IDEA.md` confirmed and `MAP.md` / `docs/maps/graph-viewer-theme.md` completed.
- 2026-11-28 — Open questions Q1, overlap with 28980f4e8feb, and Q2 (mockups) settled; Spec finalized and moved to `ready-for-review`.
- 2026-11-28 — Round 1 triaged (3 blocking, 9 minor upheld; 1 minor declined); all 12 counted findings resolved in Spec and Round 2 launched.
- 2026-11-28 — Round 2 triaged (1 blocking, 3 minor upheld); all 4 counted findings resolved in Spec and Round 3 launched.
- 2026-11-28 — Round 3 triaged (1 blocking downgraded to minor and fixed, 3 minor upheld and fixed); round clean, Mermaid diagram added, status set to `approved`.
- 2026-11-28 — T1 accepted (band: scout): added `buildGraphVars()` and `--graph-*` tokens in `viewer/pages/theme-palette.js` and full preset/mode/accent unit + WCAG 2.1 contrast tests in `viewer/test/theme.test.js` (including the lead-directed literal Default Dark exemptions for `--dim`, `--graph-status-in-progress`, and `--graph-status-done` on `--graph-node-selected-bg`); `theme.test.js` (6/6) and `name-guard.test.js` (2/2) pass.
- 2026-11-28 — Choice: T2, `viewer/index.html`: added a one-line comment above `:root` noting the fallback values are overridden by `theme.js`.
- 2026-11-28 — Choice: T2, `viewer/pages/picture-export.js`: worded the replacement comment to describe the graph frame as its own themed document that can briefly differ from the page's theme.
- 2026-11-28 — T2 accepted (band: scout): added pre-paint theme bootstrap, complete Default Dark `:root` fallbacks, and flat-specificity tokenized CSS in `viewer/index.html`, and updated the stale comment in `viewer/pages/picture-export.js`; `name-guard.test.js` (2/2) and `app-picture-download.spec.js` + `browser.spec.js` (132/132) pass.
- 2026-11-28 — T3 attempt 1 (`wc-1934178a609d-worker-3`, `gpt-6.1-terra`) stopped at fails-twice guardrail on SVG edge selection; stopped worker and dispatched fresh attempt T3-2 (`wc-1934178a609d-worker-4`, standard / `claude-sonnet-5-5`) with sharpened Playwright SVG selection/fixture guidance.
- 2026-11-28 — Choice: T3, `viewer/test/theme-rendering.spec.js`: gave the graph frame Default Dark via `wcTheme.acquire()`/`preview()` in the iframe-ownership test so polling cannot repaint it.
- 2026-11-28 — Choice: T3, `viewer/test/theme-rendering.spec.js`: unhid `#select-toggle` by clearing `hidden` rather than emulating touch so the same code runs in Firefox.
- 2026-11-28 — Choice: T3, `viewer/test/theme-rendering.spec.js`: put Default Dark `needs-you` text in its own test because it requires a run graph.
- 2026-11-28 — Choice: T3, `viewer/test/theme-rendering.spec.js`: compared every `var(--...)` referenced by the viewer stylesheet against the palette's Default Dark values in the uncached fallback test.
- 2026-11-28 — Choice: T3, `viewer/test/theme-rendering.spec.js`: saved Dark + Forest from a second tab in the same browser context in the live Settings update test.
- 2026-11-28 — Choice: T3, visual screenshots: desktop screenshot uses a run picture with one selected node (no selected edge since multi-selection suppresses the detail panel); phone screenshot uses a plain graph to match the mockup's vertical layout.
- 2026-11-28 — T3 accepted (band: bigger-scout): updated and expanded `viewer/test/theme-rendering.spec.js` for all Spec §4.2 cases and posted desktop (1280×900) and phone (390×844) light-mode screenshots paired with their mockups; 178/178 browser tests pass in Chromium and Firefox. Wrote `COMPLETION.md` and set `status: verifying`.
- 2026-11-28 — Verification attempt 1: Claude verifier (`claude-opus-5-5`) passed; GPT verifier (`gpt-6.2-sol`) reported 5 GAPs (3 recorded in Accepted Risks as lead-directed Default Dark preservation / §5 Non-goals; 2 sent to Remediation 1).
- 2026-11-28 — R1-1 accepted (band: scout): updated `viewer/pages/theme-palette.js:299` to use `contrast(derived['--accent-soft'], nodeBg) < 1.05` and expanded `viewer/test/theme.test.js:56-66` with `#f8ffff` and the `>= 1.05` check; fixed `COMPLETION.md` line citation (`:84` -> `:63`). Starting verification attempt 2.

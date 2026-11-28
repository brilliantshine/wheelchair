---
slug: graph-viewer-theme
status: planning
created: 2026-11-28
---

# Theme the graph viewer and its PNG export

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

### Q1: Should Default Dark lighten the red "needs you" text inside graph nodes for readability?
- **Context:** In Default Dark today, the red "needs you" status label and prompt text inside a graph node use `#c4645f` on the `#21252c` node fill (3.91:1 contrast, below the 4.5:1 normal-text bar). Other dark presets fail 4.5:1 with `#c4645f` too. Wheelchair's dark palette already defines `--bad-text: #e09a96` (6.9:1 on `#21252c`, passing on every dark preset).
- **Options:**
  - Use `--bad-text` (`#e09a96`) in every dark preset, including Default Dark (slight lightening of that one red label in Default Dark; all other Default Dark colors and opacities stay identical).
  - Keep `#c4645f` in Default Dark only, and use `--bad-text` (`#e09a96`) in the other dark presets.
- **Recommendation:** Use `--bad-text` (`#e09a96`) in every dark preset, including Default Dark — matches how the main app pages treat `--bad-text` and avoids a readability gap in Default Dark.

### Q2: Agree the mockups
- **Context:** Designer is creating desktop (1280×900) and phone (390×844) light-mode graph viewer mockups showing nodes, selection, run-status badges/strokes, edges, group regions, detail panel, and topbar.
- **Options:** Approve the mockups or request visual changes.
- **Recommendation:** Review once the designer posts them.

### Overlap with 28980f4e8feb (Fix squished composer text and accent): both touch `viewer/test/theme-rendering.spec.js`
- **Context:** That small fix edits `viewer/pages/thread.css` and `viewer/test/theme-rendering.spec.js` (currently verified, awaiting PR). No production-code overlap with `viewer/index.html` or `viewer/pages/picture-export.js`.
- **Options:** Keep the plan as it is (reconcile test file at merge if needed), or wait/split test updates.
- **Recommendation:** Keep the plan as it is (check if finished before posting).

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

## Spec

*(In progress — will be finalized once Q1 and Q2 are settled.)*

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

- 2026-11-28 — Plan created after `IDEA.md` confirmed and `MAP.md` / `docs/maps/graph-viewer-theme.md` completed.

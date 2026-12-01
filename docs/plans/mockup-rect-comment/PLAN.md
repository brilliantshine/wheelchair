---
slug: mockup-rect-comment
status: planning
created: 2026-12-01
---

# Rectangle drag-select for mockup spot comments

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: On the full-size picture page, how should dragging a rectangle work alongside dragging to pan?
- **Context:** Today, on the full-size picture page (`viewer/pages/picture-viewport.js`), a single-pointer drag pans the zoomed mockup even while spot-comment mode is active. Adding drag-to-select a rectangle directly conflicts with single-pointer drag-to-pan in spot mode.
- **Options:**
  1. **Drag draws a rectangle in spot mode** — Single-pointer drag on the mockup draws a rectangle instead of panning. Pinch/two-finger drag still pans and zooms, scroll wheel and zoom buttons still zoom, and dragging outside the mockup frame (or exiting spot mode) still pans.
  2. **Add a Mark / Pan switch in spot mode** — Show a small toggle in the picture toolbar while spot mode is active so you can switch between drawing a rectangle and single-pointer panning without losing your draft.
- **Recommendation:** Option 1 (drag draws a rectangle in spot mode). It matches the direct click-for-dot / drag-for-rectangle model with no extra toolbar chrome.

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

## Spec

*(In progress — waiting on Q1 before completing the Spec.)*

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

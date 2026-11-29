---
slug: artifact-zoom-pan
status: planning
created: 2026-11-29
---

# Zoom, pan, and center for artifact viewing

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q2: How should a mockup or screenshot open by default on the full-size picture page?
- **Context:** Today mockups and screenshots open at 100% (1:1 CSS pixels) pinned to the top-left of a scrolling container. On a phone, a wide desktop mockup is clipped; on a desktop, a small phone mockup sits in the top-left corner.
- **Options:**
  1. Fit to screen, centered (scaled down to fit if larger than the viewport; centered at 100% if it already fits).
  2. True size (100%), centered in the viewport.
- **Recommendation:** Option 1 — fitting large mockups to the viewport immediately shows the whole screen on a phone or small window, while keeping smaller mockups crisp at 100% and centered.

### Q3: How should zoom and pan behave while "Comment on a spot" is active?
- **Context:** Mockups support tapping a spot to send coordinates to the thread. On a phone, you may want to zoom in on a small control before tapping it.
- **Options:**
  1. Keep pan and zoom active during spot-comment mode: a quick tap/click places the pin, while dragging past a small threshold or pinching still pans and zooms.
  2. Lock pan and zoom while spot-comment mode is active: position the view first, then tap "Comment on a spot" to place the pin.
- **Recommendation:** Option 1 — lets you adjust the view to hit a small target accurately without leaving spot-comment mode.

### Q4: Agree the mockups
- **Context:** The full-size picture page gains visible zoom, pan, and center controls on both desktop and phone.
- **Options:** Review and agree the designer's mockups (desktop and phone views).
- **Recommendation:** Agree mockups before moving to review.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Keep inline thread artifact cards as non-zoomable scaled previews; put zoom, pan, and center on the full-size picture page. | Avoids scroll-hijacking and cramped touch gestures inside the scrolling chat feed; users tap "Open full size" to inspect closely. | defaulted |
| 2 | Zoom range supports fitting any mockup down to the viewport (floor `min(0.1, fitScale)`) and zooming in up to `4` (400%). | Lets wide desktop mockups fit completely on narrow phones and lets small phone mockups be inspected closely on large monitors. | defaulted |
| 3 | Standard desktop and touch gestures: mouse drag to pan, wheel/trackpad pinch to zoom around pointer, one-finger touch drag to pan, two-finger pinch to zoom around midpoint, plus toolbar buttons (`-`, zoom % / reset, `+`, Center/Fit) and keyboard shortcuts (`+`/`=`, `-`, `0`). | Matches standard canvas viewers and works without special modifier keys since mockups are static previews. | defaulted |
| 4 | Fix spot-comment coordinate conversion (`viewer/pages/diagram.js`) to divide by the actual rendered scale (`rect.width / spec.width`, `rect.height / spec.height`) instead of capping at `1`. | Current `Math.min(1, ...)` cap produces wrong coordinates whenever a mockup is zoomed above 100%. | defaulted |
| 5 | Keep PNG and HTML exports independent of the current zoom/pan viewport (always exporting full design dimensions). | Matches existing export contract and `picture-export.js` behavior. | defaulted |
| 6 | Scope: add zoom, pan, and center to mockups and screenshots (`view=image`) on the full-size picture page, plus a Center/Fit button in the graph viewer (`viewer/index.html`). Forms, plain HTML artifacts, and inline thread cards stay as they are. | User selected "Mockups, screenshots, and graph center". | user |

## Spec

*In progress — being populated as Open Questions settle.*

### Scope
- **Picture page mockups** (`card.format === 'mockup'` and `card.kind === 'image'` with `card.mockup` when viewing the mockup): rendered inside a zoomable, pannable, centerable viewport canvas with toolbar controls (`-`, zoom % readout/reset, `+`, Center/Fit).
- **Picture page screenshots** (`view=image` on `card.kind === 'image'`): rendered inside the same zoomable, pannable, centerable viewport canvas with the same controls.
- **Graph viewer** (`viewer/index.html`): add a Center/Fit button to the existing zoom control bar so graph artifacts (including those opened on the picture page and in asides) have Center alongside `+` and `-`.
- **Unchanged:** inline thread artifact cards (`viewer/pages/thread.js`, `viewer/pages/diagram.js` inline `mockup()`), form artifacts, plain HTML artifacts, and PNG/HTML download dimensions.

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

- 2026-11-29: Created PLAN.md after IDEA.md confirmation and mapper completion (`a1634628`).

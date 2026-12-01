---
slug: mockup-rect-comment
status: confirmed
mode: thorough
created: 2026-12-01
---

# Rectangle drag-select for mockup spot comments

## What we're building

Adding rectangle drag-select to mockup spot comments. When spot-comment mode is on, clicking or tapping a mockup still places a single dot just like today, while pressing and dragging draws a rectangle from where you start dragging to where you let go so you can comment on a whole area.

## Why — the problem

Today, mockup spot comments only let you mark a single point. When Collin wants to give feedback on a region—such as a button bar, a card, a header, or a misaligned block—a single dot does not show the bounds of the area being talked about.

## What good looks like

- In mockup spot-comment mode, clicking or tapping places a single dot and sends a point comment just like today.
- Pressing and dragging draws a visible rectangle from where you started dragging to where you let go, regardless of drag direction.
- Sending a comment for a rectangle sends the mockup file, the selected rectangle's bounds, and your comment text so the lead and designer know the exact area.
- Canceling spot-comment mode clears the dot or rectangle, and existing mockup viewing and zooming continue to work cleanly.

## Not doing

- Freehand drawing, arrows, circles, or other annotation shapes.
- Selecting multiple dots or multiple rectangles in one comment.
- Adding spot or rectangle comments to non-mockup artifacts (graphs, forms, or screenshots).

## Constraints

- Works in both Chromium and Firefox, on desktop and phone screens.
- Existing single-dot spot comments continue to work as they do today.

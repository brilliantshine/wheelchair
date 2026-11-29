---
slug: background-panel-grouping
status: confirmed
mode: thorough
created: 2026-11-28
---

# Group background panels on Settings and New thread

## What we're building

Clean up how app pages wrap headings, descriptions, and controls when a custom background image is active. Instead of giving individual headings or single lines their own floating background boxes, related content will sit together in cohesive grouped panels. On the New thread page, the "New thread" title will sit centered at the top inside the main form block instead of floating above it.

## Why — the problem

When a custom background image is turned on, recent fixes gave individual headings and descriptions their own dark boxes to stay readable. In Settings (such as AI providers), that leaves separate floating strips for the page title, each section heading, and the lists underneath instead of cohesive groups. On New thread, the "New thread" heading floats in a small box above the form block, even though "Saved directories" below already keeps its heading inside its block.

## What good looks like

- With a custom background image active, Settings pages group related headings, descriptions, and controls into cohesive blocks instead of separate boxes around individual lines.
- On New thread, the "New thread" heading is centered at the top inside the main form block (extending the block upward), while "Saved directories" stays its own separate block below.
- Any other app pages with the same fragmented single-line background boxes are reviewed and grouped cleanly where it fits.
- Without a custom background image, pages remain clean and familiar, and all screens remain readable and usable on desktop and phone.

## Not doing

- Not changing how custom background images are uploaded, saved, or configured.
- Not changing theme colors or adding new settings controls.
- Not merging "Saved directories" into the New thread form block.

## Constraints

- Content surfaces over a background image must remain opaque so text and controls stay readable.
- Layouts must work across desktop and phone widths, dark and light themes, and Chromium and Firefox.

---
slug: artifact-zoom-pan
status: confirmed
mode: thorough
created: 2026-11-29
---

# Zoom, pan, and center for artifact viewing

## What we're building

Add zoom, pan, and center controls to the artifact viewer so mockups (and other artifacts that lack these controls today) can be inspected comfortably on both phone and desktop. You should be able to zoom in on details, zoom out to see the whole screen, drag to pan around, and recenter the view in one action.

## Why — the problem

Today, opening a mockup full size displays it at its fixed pixel size in a plain scrolling page. On a phone or a smaller window, a wide desktop mockup is hard to take in all at once; on a large screen, a small mobile mockup can be hard to inspect closely. Graph artifacts already have zoom, pan, and recenter controls, while mockups do not.

## What good looks like

- Opening a mockup lets you zoom in and out smoothly, pan around freely, and recenter or fit it back into view with one tap or click.
- It feels natural on both touchscreens (phones) and desktop (mouse/trackpad and buttons).
- Existing mockup features—especially commenting on a spot and downloading—continue to work accurately at any zoom level or pan position.

## Not doing

- Redesigning how mockups are generated or changing the mockup HTML format.
- Adding drawing, annotation, or editing tools beyond the existing spot-comment feature.
- Rebuilding the existing graph viewer's zoom and pan from scratch.

## Constraints

- Must work in both Chromium and Firefox, and on mobile touchscreens as well as desktop browsers.
- Mockups remain isolated from the app (no scripts running inside mockups).
- Must not break existing spot comments, PNG/HTML downloads, or archived thread viewing.

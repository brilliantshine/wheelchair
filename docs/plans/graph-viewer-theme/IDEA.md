---
slug: graph-viewer-theme
status: confirmed
mode: thorough
created: 2026-11-28
---

# Theme the graph viewer and its PNG export

## What we're building

Wheelchair's graph viewer and its PNG export will follow the user's chosen theme: light, dark, or system color mode, curated theme presets, and custom accent color. Diagrams viewed on their own, embedded in threads and picture pages, or downloaded as PNG images will match the rest of the app while keeping Default Dark looking the same as it does today.

## Why — the problem

The main Wheelchair app pages and plan documents already follow the user's color mode, preset, and custom accent color, but the graph viewer was split off from that work and stays stuck in Default Dark. When someone uses light mode or another preset, embedded graphs and full-size graph pages look out of place against the rest of the app, and exported PNGs stay dark instead of matching their chosen theme.

## What good looks like

- Opening a graph directly, viewing it embedded in a thread, aside, or picture page, or switching themes live updates the graph viewer's colors to match the chosen mode, preset, and custom accent color without a flash of the wrong background on reload.
- Default Dark looks the same as it does today.
- Text, node labels, borders, selection highlights, status indicators, edges, detail leaders, sequence markers, and danger/error cues stay clear and readable across every dark and light preset, including extreme light or dark custom accent colors.
- Exporting a graph as a PNG produces an image whose background and graph colors match the themed graph viewer.

## Not doing

- Changing the main app pages, Settings theme editor, standalone document page, sign-in page, or embedded terminal (already handled in the parent theme thread).
- Adding new theme presets, typography controls, layout density, or corner-radius settings.
- Changing graph layout geometry, editing interactions, or server-side graph validation rules.

## Constraints

- Builds on Wheelchair's existing theme settings, presets, and contrast derivation from the parent theme thread (`docs/plans/theme-options/PLAN.md`).
- Preserves Default Dark appearance without unintended color or opacity regressions.
- Resolves the open graph-viewer styling, selector priority, opacity, contrast, uncached first-load fallback, and PNG export issues recorded in `docs/plans/theme-options/PLAN.md` (Review Rounds 1–6).
- Works in both Chromium and Firefox, matching Wheelchair's browser test requirements.

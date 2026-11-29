---
slug: custom-theme-creator
status: confirmed
mode: thorough
created: 2026-11-29
---

# Custom theme creator

## What we're building

A custom theme creator inside Settings → You so Collin can design, preview, and save multiple named themes. Each custom theme starts from a built-in preset (or an existing custom theme) and lets Collin tweak a focused set of core colors — background, surfaces, text, borders, and accent — while the app automatically derives the supporting shades and readable contrast.

## Why — the problem

Right now Settings → You only offers six fixed presets and a single accent color override. There is no way to customize backgrounds, panels, text, or borders, or to save named personal themes to switch between.

## What good looks like

- In Settings → You, Collin can create a new custom theme, name it, adjust its core colors, and preview the result live before saving.
- Supporting shades (nested panels, muted text, hover states, subtle lines, graph colors, and spinners) are derived automatically from the core colors so themes stay cohesive and readable without hand-tuning dozens of values.
- Saved custom themes appear in Settings → You so Collin can select, edit, rename, or delete them.
- Active custom themes load before paint across all signed-in app pages, graph views, and standalone docs, and sync across tabs just like built-in presets.

## Not doing

- Raw editing of every individual CSS token or semantic status colors (good/warn/bad).
- Importing, exporting, or sharing themes between hubs.
- Changing the terminal's hardcoded dark palette or the separate background-image feature.

## Constraints

- Existing built-in presets, accent overrides, and saved theme settings must keep working without migration breakage.
- Pre-paint loading, `localStorage` caching, cross-tab sync, and revision-checked hub saves must continue to work cleanly.
- Works comfortably on both desktop and phone screens.

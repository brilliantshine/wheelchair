---
slug: projects-page
status: draft
mode: thorough
created: 2026-11-28
---

# Rework Features into Projects

## What we're building

Turn the Features area into a Projects area where each project has its own home in the app. Move per-project configuration — starting with verification defaults and Project tools — out of Settings and into Projects.

## Why — the problem

Per-project settings are currently scattered inside Settings (verification defaults under Settings → Threads, and Project tools as its own Settings category). Projects feel bolted onto Settings instead of having a dedicated place of their own, while the Features page already lists projects in its sidebar.

## What good looks like

- Opening the app shows Projects where Features used to be, giving each project a clear home.
- Per-project verification defaults and Project tools are managed under Projects rather than buried in Settings.
- Settings holds only app-wide preferences and global defaults.

## Not doing

- Changing how verification levels or project tools work under the hood.

## Constraints

- Existing bookmarks or links to the old Features page or Project tools settings should not silently break.

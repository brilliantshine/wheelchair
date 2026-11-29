---
slug: projects-page
status: confirmed
mode: thorough
created: 2026-11-28
---

# Rework Features into Projects

## What we're building

Turn the Features area into a Projects area where each project has its own home in the app, with tabs separating its **Work** (features, stages, and things waiting on you) from its **Settings** (per-project configuration such as verification defaults and Project tools). Move those per-project settings out of the global Settings page into each project's Settings tab.

## Why — the problem

Per-project settings are currently scattered inside global Settings (verification defaults under Settings → Threads, and Project tools as its own Settings category). Projects feel bolted onto Settings instead of having a dedicated place of their own, while the Features page already lists projects in its sidebar.

## What good looks like

- Opening the app shows **Projects** where **Features** used to be.
- Picking a project lets you switch between its **Work** tab (its features/stages and Needs you items) and its **Settings** tab (its verification default, Project tools, and any other per-project settings we move there).
- Global Settings holds only app-wide preferences and defaults, not per-project lists or Project tools.

## Not doing

- Changing how verification levels or project tools work under the hood.
- Replacing the Threads page or changing how individual threads work.

## Constraints

- Existing bookmarks or links to the old Features page or Settings → Project tools should continue to work (redirect or land cleanly in Projects).

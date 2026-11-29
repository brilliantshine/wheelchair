---
slug: graphs-to-artifacts
status: confirmed
mode: thorough
created: 2026-11-28
---

# Rename graphs to artifacts

## What we're building

Rename wheelchair's "graphs" concept to "artifacts" everywhere — in the app UI, plan folders, protocol rules, and card/API names — because it now holds diagrams, forms, static HTML, and mockups rather than only box-and-arrow graphs. Existing threads and saved plans keep working without breaking.

## Why — the problem

The name "graphs" is left over from when the viewer only showed box-and-arrow graphs. Today the same system handles mockups, structured forms, and static HTML too, so calling the whole category "graphs" is misleading for both people and agents.

## What good looks like

- The app refers to these visual outputs as artifacts (in the sidebar, cards, and full-size views).
- New plans store visual outputs in an `artifacts/` folder and use artifact names in cards, APIs, and protocol instructions.
- Existing live and archived threads, stored cards, and older plans that used `graphs/` still open and display properly.

## Not doing

- Renaming unrelated uses of "graph" such as `graphify` / `graphify-out/`.
- Removing or replacing the box-and-arrow graph format itself — a box-and-arrow diagram is still one kind of artifact.
- Rewriting historical plan folders already committed under `docs/plans/`.

## Constraints

- Existing live and archived threads, stored cards, and older plans using the old names must keep working.
- Existing machine/viewer state and running setups must not break on upgrade.

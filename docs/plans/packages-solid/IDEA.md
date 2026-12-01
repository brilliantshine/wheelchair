---
slug: packages-solid
status: confirmed   # draft | confirmed
mode: thorough   # thorough | two-part | proof-of-concept
created: 2026-11-30
---

# Make feature packages solid

## What we're building

The three pieces the feature-packages build left for later: packages survive handing a
thread off or importing it, the sidebar remembers which package groups you collapsed, and
the Agents tab still shows a package after it is archived.

## Why — the problem

- Handing off or importing a thread that belongs to a package, or one that runs a
  package, drops that link: the member no longer shows "Part of", and the coordinator
  loses its members.
- Package groups in the sidebar always come back expanded, unlike other sidebar state.
- Once a package is archived it vanishes from the Agents tab, though the sidebar and
  roadmap still show it.

## What good looks like

- After a handoff and import, a member still shows its "Part of" chip and its package's
  roadmap still lists it; a handed-off coordinator still shows its roadmap and members.
- Collapse a package group, reload the page: it stays collapsed in that browser.
- An archived package's coordinator and its member leads appear on the Agents tab,
  clearly read-only.

## Not doing

- Any other change to how packages work.

## Constraints

- Follows the repo's CONTRIBUTING.md.

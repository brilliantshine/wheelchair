---
slug: sidebar-collapse-buttons
status: confirmed
mode: thorough
created: 2026-12-02
---

# Redesign the thread page sidebar collapse buttons

## What we're building

A cleaner replacement for the two controls on the thread page that hide and show the left thread list and the right files panel on wide screens. Before committing to one design, we will compare visual mockups of several alternatives and build the chosen one.

## Why — the problem

Today both collapse controls are bordered square boxes showing `«` and `»` characters. The left one sits wedged beside `+ New thread`, the right one floats alone above the files list, and collapsing either panel leaves an awkward 44px strip on that side. They feel bolted on instead of part of the page.

## What good looks like

- Hiding and showing the left thread list and right files panel on wide screens feels natural and visually fits the rest of the thread page.
- Both controls look intentional in open and collapsed states, across light and dark themes.
- The user can still toggle each panel independently, and the browser remembers each panel's collapsed state.
- Narrow/phone layouts, the aside panel, assistant/project-lead threads, and the floating assistant button continue to work without overlap or broken layout.

## Not doing

- Changing how the thread list or files panel work on phones or narrow screens (below the wide-screen breakpoint).
- Adding new sidebars or changing sidebar collapse behavior on other pages like Agents or Projects.
- Changing how the thread list resize drag handle works, unless the chosen collapse design directly interacts with it.

## Constraints

- Works cleanly in both Chromium and Firefox, and in both light and dark themes (including custom themes).
- Preserves keyboard accessibility and clear screen-reader labels for both controls.
- Collapse state remains a per-browser preference stored locally.

---
slug: projects-agents-sidebars
status: confirmed
mode: thorough
created: 2026-12-05
---

# Collapsible sidebars on Projects and Agents

## What we're building

Add the same desktop hide and show controls used on Threads to the Projects and Machines sidebar and to the lead list and agent details panels on Agents.

## Why — the problem

The sidebars take up space even when someone is focused on project work or the agent tree. On Threads, they can hide a panel until they need it again.

## What good looks like

- Hover a divider to reveal the same style of toggle as on Threads. Once a panel is hidden, its toggle is available at the outer edge.
- Hide or restore each panel independently. The main view takes up the freed space and keeps the current project or agent selection.
- The browser remembers each panel's state. The toggles work by keyboard, and phone navigation works as it does today.

## Not doing

- Adding drag-to-resize controls.
- Changing the Threads layout or designing a new phone layout.

## Constraints

- Match the current Threads controls at the desktop breakpoint of 900 CSS pixels.

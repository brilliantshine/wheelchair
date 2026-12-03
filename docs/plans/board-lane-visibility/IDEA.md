---
slug: board-lane-visibility
status: confirmed
mode: thorough
created: 2026-12-02
---

# Show or hide priority groups in the Threads list

## What we're building

Each project's Projects board has four priority groups: Active, Up next, Backlog, and Someday. We are adding a "Show in threads list" checkbox to each priority group so you can choose which priority groups appear in the Threads list. By default, only Active and Up next are checked and shown.

## Why — the problem

Right now, the Threads list shows every open thread and saved stub regardless of its priority on the Projects board. As Backlog and Someday items build up, they crowd the Threads list and make it harder to focus on current work.

## What good looks like

- On the Projects board (in Priority view), each of the four priority groups has a "Show in threads list" checkbox.
- By default, Active and Up next are checked, and Backlog and Someday are unchecked.
- The Threads list — including the thread sidebar — shows threads in a project's checked priority groups and hides threads in its unchecked priority groups.
- Checking or unchecking a priority group saves that choice for the project and updates the Threads list.

## Not doing

- Adding visibility checkboxes to custom topic groups (only the four priority groups get them).
- Changing which priority group new threads or saved stubs land in by default.
- Hiding archived threads when you switch to the Archived view.
- Moving, archiving, or deleting threads when their priority group is unchecked.

## Constraints

- Existing projects with no saved setting must default to showing Active and Up next only.
- Must work for both single-repo and multi-repo projects.
- Controls and layout must work cleanly on both phone and desktop screens.
- User-facing changes must be reflected in the matching pages under `docs/guide/`.

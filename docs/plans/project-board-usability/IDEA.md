---
slug: project-board-usability
status: confirmed
mode: thorough
created: 2026-12-02
---

# Project board search and quick manage

## What we're building

Make the Projects page's Board tab faster and easier to use. We are adding a search bar to find threads on the board quickly, and a "Quick manage" switch that lets you drag threads around between groups without clicking through a dropdown on every card.

## Why — the problem

When a project grows, scanning lanes or groups to find one thread takes too long. Organizing threads into groups is also slow today because each card has to be changed one at a time through a small dropdown menu.

## What good looks like

- Typing in the board's search bar narrows the visible threads right away, and clearing it brings everything back.
- Turning on "Quick manage" puts the board into an organizing view where you can drag threads directly between groups, and turning it off returns to the normal board view.
- Dropping a thread into a group saves right away and stays there after the board refreshes or reloads.
- The board stays easy to use on both desktop and phone screens.

## Not doing

- Changing how projects, threads, or stubs are created or started.
- Building a cross-project search or a multi-project board.
- Removing the existing card controls when Quick manage is off.

## Constraints

- Changes must go through the existing hub board API so the server stays the source of truth.
- Must work cleanly on desktop and phone screens, in both Chromium and Firefox.
- Background board refreshes must not clear the search box or interrupt an active drag.

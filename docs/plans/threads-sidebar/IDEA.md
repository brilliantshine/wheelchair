---
slug: threads-sidebar
status: confirmed
mode: thorough
created: 2026-12-02
---

# Better threads sidebar

## What we're building

A more navigable threads sidebar in the wheelchair app with collapsible project groups, a search bar, and a sort control. You can fold away projects you are not working in, filter threads by project name, thread name, or status (such as reviewing or verifying), and sort by last user turn (the default), creation date, or project name.

## Why — the problem

As the number of projects and threads grows, the threads list becomes long and hard to scan. Today there is no way to collapse projects you do not need right now, search by project, thread name, or status, or switch between sorting by recent user activity, creation date, or project name.

## What good looks like

- Each project group in the threads sidebar can be collapsed and expanded so you can focus on the projects you care about.
- A search bar filters the list as you type by project name, thread name, or status (such as reviewing, verifying, building, or done).
- A sort control lets you switch between last user turn (default), creation date, and project name, and the sidebar reorders to match.
- The controls work cleanly on both desktop and phone screens, and background refreshes do not wipe out your search query, sort choice, or collapsed projects.

## Not doing

- Changing how threads are created, archived, or merged.
- Redesigning the thread conversation view or the Projects, Agents, and Settings pages.
- Changing how thread statuses are defined on the server; search matches the statuses the app shows.

## Constraints

- Must work cleanly on both desktop and mobile screens.
- Background list refreshes must keep the user's search text, sort choice, and collapsed project state intact.

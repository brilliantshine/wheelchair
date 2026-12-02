---
slug: project-board
status: confirmed
mode: thorough
created: 2026-12-02
---

# Project board and project-lead organization

## What we're building

A new **Board** tab on the Projects page (next to **Work** and **Settings**) where a project's active and saved-for-later threads are organized using both priority lanes and topic groups. Alongside the UI, we are giving each project's **Project lead** the ability to organize that board—creating and managing topic groups and moving threads between lanes and groups when you ask.

## Why — the problem

Working on more than about 6 active threads at once gets hard to keep track of, so extra ideas get saved as "later" threads (stubs). Right now those saved-for-later threads pile up in a flat list with no way to sort what's next or group related ideas together.

Today, the Projects page's **Work** tab only shows active features across automated stage columns (*Idea* through *Merged*) and excludes unopened saved-for-later threads. Meanwhile, the project lead can report on and manage individual threads, but cannot group or organize them.

## What good looks like

- Selecting a project (single-repo or multi-repo) on the Projects page shows a **Board** tab next to **Work** and **Settings**, usable on both desktop and phone.
- Both active threads and unopened saved-for-later threads appear on the board, organized into priority lanes (giving a clear queue for what's next and a visual cue around active thread count) and topic groups (clustering related ideas).
- You can create, rename, and remove topic groups and move threads between priority lanes and topic groups directly from the Board tab.
- You can ask a project's lead to organize the board (manage groups, move threads between lanes and groups, or tidy up saved-for-later ideas), and those changes appear on the board right away.
- Opening a saved-for-later thread or archiving a finished thread works smoothly with the board without losing or corrupting your organization.

## Not doing

- Replacing or changing the automatic stage columns on the **Work** tab.
- A combined cross-project board under **All projects** (the board belongs to a single selected project).
- Hard-blocking new threads when you have more than 6 active (the active count is a visual cue, not a lock).
- Letting the project lead reorganize the board unprompted without you asking, or touch another project's board.
- Rebuilding the main Threads sidebar around board lanes or groups.

## Constraints

- Board data must be keyed to the selected project (machine + normalized path, including multi-repo projects) and persisted safely across hub restarts.
- Project-lead board actions must follow existing project-lead boundaries: only the project's live project lead can run them, only for non-special threads in that same project, and they are refused when project leads are turned off.
- The user guide (`docs/guide/`) must be updated to match the new Board tab and project-lead capabilities.

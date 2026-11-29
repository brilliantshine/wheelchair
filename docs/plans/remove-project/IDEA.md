---
slug: remove-project
status: confirmed
mode: thorough
created: 2026-11-29
---

# Remove a project from Wheelchair

## What we're building

A way to disconnect a project from Wheelchair directly from the Projects tab. Removing a project severs its connection to Wheelchair without touching the project folder or repository on disk.

## Why — the problem

Once a project appears in Wheelchair—whether added as a saved folder, found by a machine's folder scan, or linked through past threads—there is no way to remove it from the Projects tab. Projects you are done with or no longer want managed by Wheelchair stay in the list and clutter the app.

## What good looks like

- From the Projects tab, you can remove a project and see it disappear from the project list.
- The removed project stays gone across page refreshes and automatic folder scans on the machine.
- The project's folder and repository files on disk are left completely untouched.
- If you decide to use Wheelchair with that project again later, you can add or reconnect it.

## Not doing

- Deleting the project's folder, git repository, or source files on disk.
- Redesigning how individual threads are archived or managed outside of disconnecting a project.

## Constraints

- Disconnecting a project must never delete or modify the user's project folder or working files on disk. (Archiving active threads uses Wheelchair's standard archive, which saves uncommitted thread work as `WIP: archived` commits on their respective thread/worker branches and removes Wheelchair's own linked thread worktrees.)
- The control and confirmation flow must work on both desktop and phone screens.

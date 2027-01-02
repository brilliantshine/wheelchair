---
slug: multi-project-sidebar
status: confirmed
mode: thorough
created: 2027-01-01
---

# Navigation across active projects

## What we're building

Rework the app's thread list so it's easy to move between active projects and return to the work you were doing. Make each project's threads and packages easy to recognize and scan, even when a package has many items.

## Why — the problem

Project sections can change places when activity updates. An expanded package can fill most of the sidebar with merged, archived, or waiting items, pushing the next project below the visible area. Switching projects then means scrolling or manually folding sections.

## What good looks like

- Activity updates leave each project in a predictable place.
- You can reach either of two active projects in one click without scrolling through the other project's threads or folding its packages.
- You can tell which project a thread or package belongs to at a glance.
- In a package like the six-item example, the two active threads are easy to spot. Merged, archived, and waiting items are still easy to find.

## Not doing

The scope is navigation and presentation in the thread list. Package membership, dependencies, and workflow stay as they are.

## Constraints

The thread list is used on both desktop and narrow screens.

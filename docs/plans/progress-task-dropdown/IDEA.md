---
slug: progress-task-dropdown
status: confirmed
mode: thorough
created: 2026-12-01
---

# Expandable task list in the building progress card

## What we're building

An expandable dropdown inside the pinned building progress card on a thread page. Tapping it opens a list of the build's tasks and shows which ones are completed, so you can check build progress right from the thread without leaving chat.

## Why — the problem

Right now, the building progress card only shows a summary count (such as "3 of 6 tasks done") and a segmented bar. When checking on a build—especially on a phone—there is no quick way to tell which tasks are already finished and which ones are still remaining without opening the plan document.

## What good looks like

- During a build, the pinned building progress card has an expandable dropdown toggle.
- Opening the dropdown shows the list of tasks for the build and clearly marks which ones are completed.
- As the build moves forward, the task list updates to reflect newly completed tasks.
- The dropdown stays collapsed by default so the pinned bar stays compact, and when expanded it reads cleanly on both phone and desktop screens.

## Not doing

- Editing, reordering, retrying, or cancelling tasks from the dropdown.
- Adding task dropdowns to the review or verification progress cards.
- Replacing the plan document's full task table or adding a separate tasks page.

## Constraints

- Existing threads and building progress cards that do not carry task details must continue to render normally without broken controls or empty dropdowns.
- Must work cleanly on narrow phone screens as well as desktop, and stay readable in both dark and light themes.

---
slug: project-lead-follow-up
status: confirmed
mode: thorough
created: 2026-12-04
---

# Project lead follow-up

## What we're building

Finish the follow-up from the first project lead release. Make it clear when a project lead acts in another thread, keep accepted messages visible and recover delivery after a lead crashes, and improve how project leads filter references to other projects. Resolve the differences between the shipped screens and the mockups for Threads, the project lead page, the pop-up, and Settings.

## Why — the problem

Project lead actions can appear as if the personal assistant sent them. A message accepted by the pop-up can disappear from view after a reload while it is still queued, and a message sent just after a crash can sit until Collin sends another message or restarts the lead. Some forms of pull request links and folder names can expose references to another project in the lead's results. Several mockups show details that differ from the app.

## What good looks like

- Other threads show “From your project lead” for messages and presses from a project lead.
- Reloading the pop-up still shows messages the app has accepted and is waiting to deliver.
- A message accepted just after the lead crashes can start a replacement on its own. A failed restart is visible and does not keep retrying.
- A project lead's results hide common variants of other projects' pull request links and distinguish project paths that share a prefix.
- Each visual difference from the [parent plan's Deferred section](../project-lead/PLAN.md#deferred) has a decision and is reflected in the app or the mockups.

## Not doing

- A general redesign of Threads, the pop-up, the composer, or Settings.

## Constraints

- The project boundary is there to prevent mistakes and keep a lead focused on its own project. It does not need to withstand deliberate attempts to bypass it.

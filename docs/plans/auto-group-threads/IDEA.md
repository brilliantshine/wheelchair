---
slug: auto-group-threads
status: confirmed
mode: thorough
created: 2026-12-02
---

# Auto-place threads into project groups

## What we're building

Automatic group placement for ungrouped threads in projects that use thread groups. When a lead starts in an ungrouped thread—or spins up a new thread—it looks at the project's groups and places the thread into a fitting one, or leaves it ungrouped if there are no groups. Users can pick a group upfront so auto-placement is skipped, and threads saved with "Save for later" without a group ask the Project lead (when enabled) to place them.

## Why — the problem

New threads, agent-created stubs, and ideas saved for later all start ungrouped until the user manually moves them on the project board. In projects with multiple groups, ungrouped threads pile up and groups drift out of sync with active work.

## What good looks like

- Starting an ungrouped thread in a project with groups leads to the lead placing it in a fitting group.
- If the project has no groups, the thread stays ungrouped.
- When an agent spins up a new thread (such as a stub), it is placed in a fitting group automatically when one is available.
- The user can specify a group when creating a thread, and when they do, the thread starts in that group and auto-placement does not run.
- Hitting "Save for later" on an ungrouped thread asks the Project lead to place it in a group if it doesn't already have one.
- If the Project lead is not enabled, "Save for later" leaves the thread ungrouped.

## Not doing

- Creating new groups when a project has no groups.
- Moving threads that already belong to a group.

## Constraints

- A user-specified group always wins; auto-placement never runs on a thread that already has a group.
- Projects with no groups leave threads ungrouped.
- "Save for later" auto-placement only runs when the Project lead is enabled.

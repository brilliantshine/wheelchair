---
slug: auto-group-threads
status: confirmed
mode: thorough
created: 2026-12-02
---

# Auto-place threads into project groups

## What we're building

Automatic group placement for ungrouped threads in projects that use thread groups. When a lead starts in an ungrouped thread—or opens an ungrouped saved idea, or spins up a new stub—it looks at the project's groups and places the thread into a fitting one, or leaves it ungrouped if there are no groups. Users can pick a group upfront (or on the Thread page) so auto-placement is skipped.

## Why — the problem

New threads, agent-created stubs, and ideas saved for later all start ungrouped until the user manually moves them on the project board. In projects with multiple groups, ungrouped threads pile up and groups drift out of sync with active work.

## What good looks like

- Starting an ungrouped thread (or opening an ungrouped saved idea) in a project with groups leads to the lead placing it in a fitting group.
- If the project has no groups, the thread stays ungrouped.
- When an agent spins up a new thread (such as a stub), it is placed in a fitting group automatically when one is available.
- The user can specify a group when creating a thread (or on the Thread page), and when they do, the thread uses that group and auto-placement does not run.

## Not doing

- Creating new groups when a project has no groups.
- Moving threads that already belong to a group.
- Background Project lead auto-grouping on "Save for later" — split into follow-up stub "Project lead auto-grouping for Save for later" (stub card `18cdcc25-e656-4e94-b92b-0f90dd76042a`).

## Constraints

- A user-specified group always wins; auto-placement never runs on a thread that already has a group.
- Projects with no groups leave threads ungrouped.

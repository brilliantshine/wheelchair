---
slug: multi-repo-projects
status: confirmed
mode: thorough
created: 2026-11-29
---

# Native multi-repo projects

## What we're building

Native support in wheelchair for projects that span multiple git repositories on the same machine. A project can group several repos together, and a single thread in that project can plan, edit, and verify changes across those repos together, then open one pull request for each repo that changed.

## Why — the problem

Today wheelchair treats every git repo as its own isolated project: one folder, one project lead, one branch, and one pull request per thread. When a real product or feature spans multiple repos (such as a backend, frontend, and shared library), you have to juggle separate projects, manually approve cross-project links between leads, split planning across threads, and you cannot test changes across repos together before opening pull requests.

## What good looks like

- On the **Projects** page (and **New thread**), you can create and manage a multi-repo project made up of several git repos on the same machine, alongside ordinary single-repo projects.
- Starting a thread in a multi-repo project gives you one thread, one plan, one review, and one build that can read, edit, and verify across the project's repos together.
- Each changed repo gets its own branch and pull request, and the thread's **Done** card shows all of them clearly, with readiness checks and optional auto-merge working cleanly across them.
- Archiving, restarting, and checking threads in a multi-repo project work as reliably as single-repo threads.
- Existing single-repo projects and threads behave identically to today with no migration needed.

## Not doing

- Combining repos into a monorepo or changing how your git repositories are structured on disk.
- Spanning one thread across multiple machines (every repo in a multi-repo project lives on one machine).
- Multi-PR support for fixing someone else's pull request (`permit` stays single-PR).

## Constraints

- Existing single-repo projects, threads, worktrees, pull requests, and handoffs must keep working without breaking changes.
- All changes must follow `CONTRIBUTING.md` rules across `viewer/`, `machine/`, and `protocol/`.

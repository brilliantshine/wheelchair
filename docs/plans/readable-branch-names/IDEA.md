---
slug: readable-branch-names
status: confirmed
mode: thorough
created: 2026-12-24
---

# Readable branch names

## What we're building

Wheelchair gives each thread's Git branch a name that says what the work is, followed by the
thread's ID, such as `wc/readable-branch-names/bd6509c3592d`. Today the branch is only the ID.

## Why — the problem

Branch names are strings of random characters. In GitHub, a terminal or a pull request list,
nobody can tell which branch belongs to which piece of work without looking it up.

## What good looks like

- A new thread's branch on GitHub shows a short, readable name for the work and its ID.
- Everything that finds a thread by its branch still works: pull requests, merge detection,
  plan documents, trying a branch, helper agents and moving a thread to another machine.
- Threads that already exist keep working on the branches they have.

## Not doing

- Renaming branches of existing threads or pull requests.
- Renaming a branch once it is on GitHub, even if its thread is retitled.

## Constraints

- The thread ID stays in the branch name, because the app matches branches to threads with it.

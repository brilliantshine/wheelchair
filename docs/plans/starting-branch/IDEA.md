---
slug: starting-branch
status: confirmed   # draft | confirmed
mode: thorough   # thorough | two-part | proof-of-concept
created: 2026-12-25
---

# Choose the branch threads start from

## What we're building

A way to choose which branch Wheelchair starts a thread's work from, such as `dev`, instead
of always using the repository's default branch. The thread's pull request goes back to
that same branch. If the branch does not exist yet, it can be created from the app.

## Why — the problem

Every thread starts from the repository's default branch and its pull request goes there.
Someone who collects work on a branch like `dev` before it reaches `main` cannot do that
with Wheelchair today.

## What good looks like

- You can pick `dev` in the app, and the thread's work starts from the latest `dev`.
- The thread's pull request targets `dev`, and finishing and automatic merging work there.
- The list of branches leaves out every branch whose name starts with `wc/`.
- If there is no `dev` branch, you can create it without leaving the app.
- If you never pick a branch, everything works as it does now.

## Not doing

- Moving a thread that has already started onto a different branch.
- Merging `dev` into `main` for you.

## Constraints

- Branches starting with `wc/` are never offered.

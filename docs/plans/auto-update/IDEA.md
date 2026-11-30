---
slug: auto-update
status: confirmed
mode: thorough
created: 2026-11-30
---

# Auto-update setting

## What we're building

An auto-update setting in wheelchair so Collin can keep it up to date from the app instead of updating by hand. It includes a choice between pulling changes directly from `main` or waiting for a release, an "Update now" button to trigger an update immediately, and possibly periodic update checks (still to be decided).

## Why — the problem

Right now, updating wheelchair means going to the machine, pulling the latest code, and running the installer manually. That creates friction every time a change lands and makes it easy for the app or connected machines to fall behind.

## What good looks like

- In Settings, Collin can turn auto-updates on or off, pick whether to follow `main` directly or wait for a release, and press "Update now" to update right away.
- When an update runs, wheelchair fetches the new version, installs it, and restarts cleanly without leaving the app or machines stuck.
- Collin can see the current update state (up to date, update available, updating, or why an update failed).
- If periodic checks are enabled, wheelchair checks for updates on its own without interrupting active work.

## Not doing

- Automatically updating the root-owned sudo helper (that stays a manual root install by Collin).
- Updating repositories other than wheelchair itself.

## Constraints

- Updates must run only against the canonical wheelchair clone, never from a worktree.
- Updates must not silently lose uncommitted local changes or break active threads.

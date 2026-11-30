---
slug: smoother-install
status: draft
mode: thorough
created: 2026-11-30
---

# Smoother installation

## What we're building

A smoother way for new users to install wheelchair without having to read through the README and manually install dependencies step by step.

## Why — the problem

Right now, people who don't want to read the README often end up being told to ask Claude CLI (or another coding agent) to install wheelchair for them and are handed a separate bash script to install the required dependencies. That setup is ad-hoc and rough around the edges.

## What good looks like

A new user can get wheelchair installed and running on their machine with minimal reading and hand-holding—without needing someone to send them a custom dependency script.

## Not doing

- TBD once we clarify the target install flow.

## Constraints

- `./install.sh` must remain idempotent and refuse linked worktrees (canonical clone guard).
- `./install.sh` never installs or updates the root `sudo-helper`.

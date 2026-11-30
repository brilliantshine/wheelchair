---
slug: smoother-install
status: confirmed
mode: thorough
created: 2026-11-30
---

# One-command installer for wheelchair

## What we're building

A single command a new user can copy from the top of the README and run in their terminal to install wheelchair's required tools, download wheelchair, and start the app—without having to read through setup instructions or ask an AI coding tool to install it for them.

## Why — the problem

Right now, setting up wheelchair takes several manual steps from the README: installing Node 20+, tmux, git, GitHub CLI, Python 3, curl, and Tailscale, signing in to GitHub and Tailscale, cloning the repo, and running `./install.sh --serve`. People who don't want to read the README often end up being told to have Claude CLI install it for them and being handed a separate bash script for the dependencies, which is clunky and fragile.

## What good looks like

- A new user on a fresh machine can run one command and end up with wheelchair's dependencies installed, the repository cloned, and `./install.sh --serve` run, with clear prompts whenever a step needs their sign-in or password (such as `sudo`, GitHub CLI login, or Tailscale login).
- If they stop halfway through (for example, to sign in) and run the same command again, it picks up cleanly without breaking or duplicating anything.
- The top of the README leads with this one-command install instead of burying new users in manual prerequisite lists.

## Not doing

- Building an AI-agent-driven install flow or custom Claude Code install prompt (the command works directly for humans).
- Installing or updating the root `sudo-helper` automatically (it stays a separate manual step).
- Bypassing interactive sign-ins for GitHub, Tailscale, or AI coding CLIs (users still sign in to their own accounts, and AI CLIs can still be installed from Settings after the app opens).
- Removing manual install instructions or changing how existing clones update with `./install.sh`.

## Constraints

- `./install.sh` must remain idempotent and refuse linked worktrees (canonical clone guard).
- `./install.sh` never installs or updates the root `sudo-helper`.
- Must work cleanly on supported platforms without breaking existing `./install.sh` behavior or installer tests (`bash install/test/run.sh`).

---
slug: agent-runtime-updates
status: confirmed   # draft | confirmed
mode: two-part   # thorough | two-part | proof-of-concept
created: 2026-12-23
---

# Keep agent programs up to date

## What we're building

Wheelchair keeps the agent programs it runs (Claude Code, Codex and the others) up to date
on each machine without Collin doing anything, so new models those programs support can be
picked in Settings without a wheelchair pull request. Choosing the model stays Collin's job.

## Why — the problem

- The agent programs go stale. Wheelchair installs them but never updates them. Claude
  Code's own updater is off on this machine and Codex (installed through npm) never
  updates itself. Today Claude Code is about a week behind and Codex is two releases behind.
- A stale program can't run a new model even when Collin picks it ("Latest Opus" only
  reaches as far as the installed Claude Code knows; a typed exact name fails on an old
  program).

## What good looks like

- A new release of an agent program gets installed on its own, on every machine, within a
  day or so, without interrupting an agent mid-turn.
- After that, Collin can switch a tier to the new model in Settings ("Latest <family>" or
  typing its name) and agents use it.
- Settings shows which version of each program is installed and when it last updated.
- Collin can turn the automatic updates off.

## Not doing

- Changing how wheelchair updates itself.
- Adding new agent programs or providers.
- Switching any tier's model automatically, for any provider (Collin chooses models himself).
- Changing the built-in model lists or default pins.

## Constraints

- Never interrupt an agent mid-turn to update its program.

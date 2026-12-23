---
slug: agent-runtime-updates
status: confirmed   # draft | confirmed
mode: two-part   # thorough | two-part | proof-of-concept
created: 2026-12-23
---

# Keep agent programs and their models current

## What we're building

Wheelchair keeps the agent programs it runs (Claude Code, Codex and the others) up to date
on each machine without Collin doing anything. A model tier can follow "the newest model
in this family" instead of one exact name, so a new minor model (Opus 5.5 → 5.6, say) is
picked up with no wheelchair pull request and no Settings change.

## Why — the problem

- The agent programs go stale. Wheelchair installs them but never updates them. Claude
  Code's own updater is off on this machine and Codex (installed through npm) never
  updates itself. Today Claude Code is about a week behind and Codex is two releases behind.
- Models go stale. Out of the box every tier is pinned to an exact model name, so a new
  Opus is never used until someone changes the pin by hand. Claude tiers can already be set
  to "Latest Opus" in Settings, but that only reaches as far as the installed Claude Code
  knows, which is stale too. GPT has no "latest" choice at all, only a "newer model
  available" note.

## What good looks like

- A new release of an agent program gets installed on its own, on every machine, within a
  day or so, without interrupting an agent mid-turn.
- When a new minor model comes out in a family a tier follows, agents started after that
  use it, with no code change and no Settings change.
- Settings shows which version of each program is installed, when it last updated, and
  which actual model each "latest" tier is running.
- Collin can turn the automatic updates off.

## Not doing

- Changing how wheelchair updates itself.
- Adding new agent programs or providers.
- Moving a tier across a major version on its own (Opus 5 → Opus 6) unless planning
  decides that's wanted.

## Constraints

- Never interrupt an agent mid-turn to update its program.

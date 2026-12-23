---
slug: agent-runtime-updates
status: draft   # draft | confirmed
mode: two-part   # thorough | two-part | proof-of-concept
created: 2026-12-23
---

# Keep agent programs and their models current

## What we're building

Wheelchair keeps the agent programs it runs (Claude Code, Codex and the others) up to date
on each machine without Collin doing anything. Each model tier can also follow "the newest
model in this family" instead of one exact name, so a new minor model release (Opus 5.5 →
5.6, say) is picked up without a wheelchair pull request or a Settings change.

## Why — the problem

- The agent programs go stale. Wheelchair installs them but never updates them. Claude
  Code's own updater is off on this machine and Codex (installed through npm) never
  updates itself. Today Claude Code is about a week behind and Codex is two releases behind.
- Models go stale. Wheelchair starts agents on the exact model name pinned for each tier,
  so a new Opus is never used until someone changes the pin by hand. GPT at least shows a
  "newer model available" note; Claude doesn't.

## What good looks like

- A new release of an agent program gets installed on its own within a day or so, without
  interrupting an agent mid-turn.
- When a new minor model comes out in a family a tier follows, the next agents start on it
  with no code change and no Settings change.
- Settings shows which version of each program, and which actual model for each tier, is in
  use now.

## Not doing

- (to be settled in planning)

## Constraints

- Never interrupt an agent mid-turn to update its program.

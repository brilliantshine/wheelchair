---
slug: internal-subagents
status: confirmed
mode: thorough
created: 2026-12-05
---

# Internal subagents on Agents

## What we're building

Show internal subagents on the Agents screen under the agent that started them. Give each one a visible status when the tool reports it.

## Why — the problem

Today, a running agent can hand work to internal subagents, but those subagents have no terminal of their own and are missing from the Agents tree. You can't see who's doing that work from the screen.

## What good looks like

- When an agent starts internal subagents, they appear as separate entries beneath it on the Agents screen.
- You can tell which of those subagents are still working and which have finished when the tool reports their status.
- You can distinguish internal subagents from agents with a terminal you can open.

## Not doing

- Creating terminals or adding controls to start or stop internal subagents from the Agents screen.

## Constraints

- The display can use only the subagent details the underlying tool reports.

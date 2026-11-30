---
slug: session-compaction
status: draft
mode: thorough
created: 2026-11-30
---

# Session compaction settings

## What we're building

Configurable session compaction in wheelchair so long-lived agent sessions automatically compact their conversation history before crossing into the high-cost long-context zone (above 200k tokens). You can control whether auto-compaction is on and what token limit triggers it from Settings.

## Why — the problem

Antigravity's built-in auto-compaction does not trigger until roughly 510k tokens, and its own settings offer no way to lower that limit. Because wheelchair leads stay alive from ideation through planning, review, build supervision, and pull-request checks—and sub-leads stay alive across an entire build—sessions routinely sit between 200k and 500k tokens for hundreds of turns, burning through weekly Gemini Ultra quota in a couple of days even with ~97% prompt caching.

## What good looks like

- Settings includes clear compaction controls so you can turn auto-compaction on or off and set the token limit where it triggers.
- When a supported session finishes a turn past that limit, wheelchair compacts it between turns while it is idle, dropping context back down well below 200k before the next turn runs.
- Compaction does not interrupt your conversation, drop messages or card presses, or cause false stuck/quiet warnings, and the agent keeps following its role rules and thread state afterward.
- Long-lived leads and sub-leads stay below the 200k long-context zone across multi-round threads.

## Not doing

- Modifying Antigravity's own CLI binary or adding unsupported keys to its native `settings.json`.
- Shrinking or splitting wheelchair's role prompt files (`lead.md`, `sub-lead.md`, etc.) in this thread.
- Changing your provider or model assignments (such as moving sub-leads off Gemini, which is already configurable in Settings).

## Constraints

- Incoming user messages, card presses, and agent-to-agent messages must never be lost or interleaved while compaction is running.
- Compaction turns must not trigger false quiet-turn nudges, spurious `result` deliveries, or premature `done` / stuck states.
- Tools or providers that do not support in-session compaction must continue working unchanged.

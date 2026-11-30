---
slug: session-compaction
status: confirmed
mode: thorough
created: 2026-11-30
---

# Session compaction settings

## What we're building

Configurable session compaction in wheelchair for Antigravity Gemini, Claude, and Codex so long-lived agent sessions automatically compact their conversation history before growing into expensive or bloated context ranges. You can turn compaction on or off and set token limits from Settings.

## Why — the problem

Wheelchair leads stay alive from ideation through planning, review, build supervision, and pull-request checks, and sub-leads stay alive across an entire build. Today, Antigravity Gemini waits until roughly 510k tokens to auto-compact and has no native setting to lower that limit—so sessions routinely spend nearly half their turns above Gemini's 200k long-context cliff and burn through weekly Ultra quota in a couple of days even with ~97% prompt caching. Claude Code waits until ~967k tokens on 1M models, and Codex defaults to ~245k (~90% of its 272k cap), with no way to tune either from wheelchair Settings.

## What good looks like

- Settings includes clear compaction controls for Gemini, Claude, and Codex so you can enable or adjust when sessions compact.
- When an Antigravity Gemini session finishes a turn past its configured limit, wheelchair compacts it between turns while idle, dropping context back down well below 200k before the next turn runs.
- Claude and Codex sessions launch with native compaction limits matching your Settings so long-lived sessions compact at your chosen ceiling.
- Compaction does not interrupt your conversation, drop messages or card presses, or cause false stuck/quiet warnings, and the agent keeps following its role rules and thread state afterward.

## Not doing

- Modifying Antigravity's own CLI binary or adding unsupported keys to its native `settings.json`.
- Shrinking or splitting wheelchair's role prompt files (`lead.md`, `sub-lead.md`, etc.) in this thread.
- Changing your provider or model assignments (such as moving sub-leads off Gemini, which is already configurable in Settings).

## Constraints

- Incoming user messages, card presses, and agent-to-agent messages must never be lost or interleaved while compaction is running.
- Compaction turns must not trigger false quiet-turn nudges, spurious `result` deliveries, or premature `done` / stuck states.
- Tools or providers that do not support compaction must continue working unchanged.

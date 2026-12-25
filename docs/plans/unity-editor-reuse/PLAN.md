---
slug: unity-editor-reuse
status: planning
created: 2026-12-24
---

# Reuse the open Unity editor

**Idea:** [Reuse the open Unity editor](IDEA.md)

## Open Questions

## Watch List

- Check how agents can identify a starting editor before it connects and how to handle a stalled launch.
- Temporary planning and verification copies are removed on session stop. Limit retention to reusable copies.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Thorough planning | Cover startup and session endings. | user |
| 2 | Confirmed reuse for the same copy only | Different copies may contain different work. | user |
| 3 | Keep Unity open after the launching session ends | Let another agent reuse the same copy. | user |
| 4 | Ask Wheelchair-launched Unity to quit normally before retiring its copy | Pause for save prompts and preserve open copies. | user |

## Spec

Agents check for an editor for the exact Windows project copy before launching. If it is starting, wait for connection. Verify the selected copy before using Unity tools. Leave it open between tasks unless asked to close it.

Keep Wheelchair-launched Unity editors for reusable copies alive across session stop and subsequent sweeps. Preserve other app cleanup. Never remove an open editor’s project copy.

Before removing any copy, request normal quit only for a verified Wheelchair-owned editor on that copy. Wait for observed exit. Preserve the copy on uncertainty, refusal, timeout or save prompt. Never force quit.

The current session stop requests termination of tracked apps. A request alone cannot establish why previous editors closed. See MAP.md.

Owners: machine/lib/win-prompt.js supplies Unity instructions to sessions through machine/service.js.

## Deferred

## Accepted Risks

## Check Once Built

## Review Rounds

## Prior Work

## Implementation Tasks

## Log

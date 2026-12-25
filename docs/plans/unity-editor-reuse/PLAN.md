---
slug: unity-editor-reuse
status: planning
created: 2026-12-24
---

# Reuse the open Unity editor

**Idea:** [Reuse the open Unity editor](IDEA.md)

## Open Questions

### Q3: Should editors for individual worker copies stay open after their work moves into the main thread?

Worker copies can contain different branches. Later edits in an old copy can miss the merge. Decide when to ask them to quit.

## Watch List

- Verify the final sync happens after save prompts settle, before checkout removal.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Thorough planning | Cover startup and session endings. | user |
| 2 | Confirmed reuse for the same copy only | Different copies may contain different work. | user |
| 3 | Keep Unity open after the launching session ends | Let another agent reuse the same copy. | user |
| 4 | Ask Wheelchair-launched Unity to quit normally before retiring its copy | Pause for save prompts and preserve open copies. | user |
| 5 | Track editors by project copy and verify process identity on restart | Session cleanup and the orphan sweep otherwise terminate tracked apps. | defaulted |
| 6 | Serialize launches and check the Windows project path before waiting for MCP | Empty results during startup cannot prove absence. Temporary copies quit at retirement. | defaulted |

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

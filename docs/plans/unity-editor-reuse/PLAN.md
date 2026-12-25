---
slug: unity-editor-reuse
status: ready-for-review
created: 2026-12-24
---

# Reuse the open Unity editor

**Idea:** [Reuse the open Unity editor](IDEA.md)

## Open Questions

## Watch List

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Thorough planning | Cover startup and session endings. | user |
| 2 | Confirmed reuse for the same copy only | Different copies may contain different work. | user |
| 3 | Keep Unity open after the launching session ends | Let another agent reuse the same copy. | user |
| 4 | Ask Wheelchair-launched Unity to quit normally before retiring its copy | Pause for save prompts and preserve open copies. | user |
| 5 | Track editors by project copy and verify process identity on restart | Session cleanup and the orphan sweep otherwise terminate tracked apps. | defaulted |
| 6 | Serialize launches and check the Windows project path before waiting for MCP | Empty results during startup cannot prove absence. Temporary copies quit at retirement. | defaulted |
| 7 | Ask Unity to quit and sync before merging a worker copy | Edits saved after merge might otherwise be stranded. | user |
| 8 | Gate worker completion before reporting the final commit and recheck before merge | The existing sub-lead merges before stopping the worker (protocol/app/sub-lead.md:265–268). | defaulted |
| 9 | Use process checks independently of MCP | MAP's unchecked provider timing, server internals and package behavior are unnecessary for launch decisions. Limit feature to WSL Windows copies. Live Windows behavior needs a build check. | defaulted |

## Spec

### Owners

- machine/lib/win.js owns the copy lifetime, launch serialization, retirement and final sync. machine/service.js calls it for session, archive and Git operations.
- machine/lib/win-apps.js owns durable editor records, process observation and normal quit. New machine/lib/win-unity.js owns Windows process discovery, project path matching and Unity executable resolution for the bridge and service.
- machine/lib/win-args.js and viewer/app/wc.js expose the bridge command. machine/lib/win-prompt.js supplies instructions. protocol/app/worker.md and sub-lead.md own handoff rules, verifier.md covers temporary checks.

### Find the right editor

For Unity-enabled WSL copies expose wc.js win editor with status-only --status and normal quit --close. Derive the path from authenticated session context. Preserve sandbox launch and control restrictions. Serialize discovery, launch, sync and retirement per copy including concurrent agents. Wait for copy preparation and successful reconciliation. Match Unity.exe by parsed -projectPath using Windows case and separator normalization and exact directory equality. Check persisted PID and creation time against live processes. Reuse matching external editors without claiming ownership. Fail closed on ambiguous matches, inaccessible identity or failed scans. Never infer exit from a missing MCP connection.

When absent, launch the project version once using the existing Windows launcher with the exact copy path. Persist launch intent before spawning and reconcile interrupted starts before retry. Return starting, open, absent or blocked with actionable reason and copy path. Route existing direct interactive Unity starts for this copy through the same guard. Preserve batch jobs and unrelated apps.

Tell agents to check first, wait for a starting editor, list connected editors, select and verify the exact copy before other Unity calls. After five minutes without connection report the stalled launch and offer a status recheck without relaunching. Sandboxed agents ask their starter for a launch if absent. Keep Unity open between tasks.

### Lifetime and cleanup

For reusable copies exempt only verified copy-owned editors from session termination, dead-pane sweeps, restart kills and wrapper kill-on-close. Recheck identity after service restart. Scope status, windows and screenshots to this copy and apply normal quit to explicit editor stop. Keep ordinary app isolation. Record launch, reuse, quit request, observed exit and reason separately. Existing forced session cleanup can explain closures but historical requests alone cannot establish exit.

Before archive, temporary planning or verification cleanup, and worktree removal, block new launches and ask only the matching owned editor to quit normally via CloseMainWindow. Wait for editor PID and creation time to disappear independently of helpers. On save prompt, external editor, missing window, timeout or uncertainty preserve the copy and checkout, report why and allow retry without repeated prompts. Never force quit. After exit perform existing final sync for persistent copies before deleting either side. Preserve conflict handling and block on failure. Retain disposable copy isolation.

### Worker handoff

Before a worker reports completion for a separate copy, run the same quit gate and reconcile saved files while its checkout exists. Inspect changes, commit only in-scope edits and rerun affected checks. Escalate unexpected edits. The sub-lead must obtain a successful preparation for the exact worker branch and tip before merging. At the machine Git merge entry point verify the worker belongs to this thread, recheck editor absence, sync state, clean checkout and unchanged tip under the copy lock through merge. Block on new edits or relaunch and return to the worker for reconciliation and rechecking. Preserve ordinary branch merges and existing post-merge removal checks.

### Validation

Extend machine/test/win-launch.test.js for startup guidance and sandbox behavior, win-args.test.js for flags, win-service.test.js for concurrent launch, different copies, session stop, restart, save prompts, external editors, failed scans and sync ordering. Exercise worker merge refusal and retry at the existing machine Git test boundary. Extend viewer/test/wc-win.test.js for CLI forwarding. Run targeted commands from repository root.

```sh
node --test machine/test/win-launch.test.js machine/test/win-args.test.js machine/test/win-service.test.js
npm --prefix viewer test -- viewer/test/wc-win.test.js
```

## Deferred

## Accepted Risks

## Check Once Built

On a disposable Windows Unity project check slow startup, two sessions sharing one editor, service restart, saved and dirty scene quit, cancellation and a saved worker edit reaching the merge. Record missing live coverage explicitly.

## Review Rounds

### Round 1 — 2026-12-24

**Input:** unity-editor-reuse v1
**State:** reserved
**Changed since initial draft:** whole Spec in scope.
**Lanes:** intent and mechanics

## Prior Work

## Implementation Tasks

## Log

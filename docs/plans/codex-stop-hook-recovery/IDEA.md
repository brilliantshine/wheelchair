---
slug: codex-stop-hook-recovery
status: confirmed
mode: thorough
created: 2026-12-06
---

# Fix the stalled Codex rollout scanner

## What we're building

Fix the rollout scanner that Wheelchair uses after a Codex notification goes missing. An already-bound session should clear the working spinner when Codex finishes, even with no follow-up message queued.

## Why — the problem

A long-running Codex session on hearth stopped sending turn-end notifications after 112 successful deliveries. The fallback recovered 18 missed turns, then stopped advancing on a turn whose rollout recorded the user input and completion. The thread kept showing that Codex was working after it had finished.

## What good looks like

- When a hook is missing after the session is bound to its rollout, the thread still clears the spinner after Codex records a completed turn, including the reported record sequence.
- The thread settles each finished turn once, even when the hook and fallback both see it.

## Not doing

Structured Stop hooks and clean hook exits are a follow-up. Recovery for a fresh pane that never sends its first hook has its own follow-up.

## Constraints

Preserve the existing notification, account and permission behavior. Existing managed sessions must still be able to finish and recover turns.

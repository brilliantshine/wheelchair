---
slug: codex-stop-hook-recovery
status: confirmed
mode: thorough
created: 2026-12-06
---

# Fix missing Codex turn endings

## What we're building

Use Codex's structured Stop hook for Wheelchair sessions when the installed CLI supports it. Keep the hook command from failing the Codex turn if Wheelchair has trouble recording or forwarding the event. Fix the rollout scanner so an already-bound Codex session can clear the working spinner when a later hook is missing.

## Why — the problem

A long-running Codex session on hearth stopped sending turn-end notifications after 112 successful deliveries. The fallback recovered 18 missed turns, then stopped advancing on a turn whose rollout recorded the user input and completion. The thread kept showing that Codex was working after it had finished.

## What good looks like

- A managed session on a supported Codex version clears the spinner when its Stop hook arrives. A temporary delivery problem leaves Codex free to keep working.
- When a hook is missing after the session is bound to its rollout, the thread still clears the spinner after Codex records a completed turn, including the reported record sequence.
- The thread settles each finished turn once, even when the hook and fallback both see it.

## Not doing

The scope is Codex turn-end detection and recovery in Wheelchair. Recovery for a fresh pane that never sends its first hook belongs to a follow-up. Changes to other CLIs' turn-end behavior or Codex itself belong to separate work.

## Constraints

Check support against the Codex CLI installed on hearth. Account configuration and permissions must be preserved. Existing managed sessions must still be able to finish and recover turns.

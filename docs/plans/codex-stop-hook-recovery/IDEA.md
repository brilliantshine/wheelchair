---
slug: codex-stop-hook-recovery
status: confirmed
mode: thorough
created: 2026-12-06
---

# Move Codex to structured Stop hooks

## What we're building

Use Codex’s structured Stop hook to report finished turns in Wheelchair sessions when the installed CLI can run it under the existing hook policy. Make the new Stop command save its notification locally and exit successfully even when forwarding is unavailable.

## Why — the problem

A long-running Codex session on hearth sent 112 legacy notifications and then stopped sending them. Fresh sessions on the same machine still sent notifications. The cause of the silence is unconfirmed. Wheelchair needs a verified structured hook path and a clean exit from its notification bridge.

## What good looks like

- On the installed supported CLI, a new or resumed session reports a completed turn through Stop. A new pane can bind its rollout from its first verified Stop and clear the working spinner.
- When Wheelchair cannot immediately forward a notification, the hook exits successfully and the saved notification can still be delivered.
- A Stop fired before Codex continues a turn cannot finish that turn early. The final completion settles once.

## Not doing

The stalled rollout scanner and a fresh pane that never sends its first hook each have a follow-up. Legacy notify delivery for already-running or older CLI panes stays on its existing path.

## Constraints

Verify the structured hook against the installed Codex CLI on hearth. Preserve existing account settings, hook approvals, machine and project policy, and intake for running panes that still send legacy notifications.

---
slug: restart-live-lead
status: confirmed
mode: thorough
created: 2026-12-06
---

# Restart a live lead from Agents

## What we're building

Add a way to restart a running lead from the Agents page. Confirm before interrupting the current turn, then start a fresh lead in the same thread.

## Why — the problem

The app exposes Restart only after a lead has stopped. If a live lead gets stuck or switches to an unwanted model or account, recovering it currently requires stopping the session from a shell.

## What good looks like

- Select a live lead in Agents and restart it without opening a shell.
- See a warning before interrupting its current turn.
- Return to the same thread with its conversation, queued messages, and saved work available.
- See a clear error and a way to continue if the old lead stops and the replacement cannot start.

## Not doing

- Add a live restart control to the thread page.
- Add restart controls for other agent roles or a model and account picker.

## Constraints

- Keep the thread and its saved work when replacing the lead.

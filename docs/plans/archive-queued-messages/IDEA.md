---
slug: archive-queued-messages
status: confirmed
mode: thorough
created: 2026-12-11
---

# Let Archive finish after confirmation

## What we're building

Use the existing Archive confirmation to warn about queued messages, running work, or cleanup that may take longer. Once you confirm, the thread moves to Archive. The app stops its agents and finishes or tracks any remaining cleanup.

## Why — the problem

A merged thread showed seven queued messages and still could not be archived. Other thread conditions can produce the same dead end after confirmation, leaving you to diagnose the blocker and try Archive again.

## What good looks like

- Open Archive and see any known consequences before the second tap.
- Confirm once to move the thread out of the active list, even if messages, agents, or cleanup are still in progress.
- If the app has to wait for a machine or preserve work that needs attention, see that status on the archived thread. The app completes recoverable cleanup without asking you to confirm Archive again.

## Not doing

Changing how messages are delivered during normal use. Automatic recovery when an already-started handoff export loses its result is tracked in the follow-up **Recover Archive after an interrupted handoff export**. Archive still moves the thread and protects its checkout while that handoff is unresolved.

## Constraints

Keep the existing two-tap confirmation. Stop agents and preserve work during cleanup. Show pending cleanup until the app can confirm it is complete.

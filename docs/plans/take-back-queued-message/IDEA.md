---
slug: take-back-queued-message
status: confirmed
mode: thorough
created: 2026-12-03
---

# Take back a queued message

## What we're building

Let the user take back a message they sent that is still waiting in the lead's queue before it gets delivered. Each queued user message gets a way to pull it back right from the thread while it is still waiting.

## Why — the problem

When the lead is busy on a turn, starting up, or paused, anything the user sends waits in a queue. Today the only action on a queued message is **Send now** (when the lead is ready) — if the user changes their mind, spots a mistake, or sees the lead answer their question before the turn ends, there is no way to stop the queued message from being sent.

## What good looks like

- Any user message still waiting in the queue can be taken back before it is delivered to the lead.
- Once taken back, the message never reaches the lead, disappears cleanly from the chat and queued count, and does not come back on refresh or in another open tab.
- If the message was already delivered to the lead just before the user tapped take back, the app tells them plainly instead of pretending it was cancelled.
- Works cleanly on both desktop and phone screens.

## Not doing

- Recalling or editing a message after it has already been delivered to the lead.
- Taking back card button presses, system notices, or messages between agents.
- Reordering queued messages (other than the existing **Send now** behavior).

## Constraints

- Only the user's own queued messages can be taken back; other items in the queue must not be affected.
- Must work across open browser tabs and page reloads without leaving stale "queued" bubbles behind.
- Must follow the project's repo law (`CONTRIBUTING.md`), including updating `docs/guide/` when user-facing behavior changes.

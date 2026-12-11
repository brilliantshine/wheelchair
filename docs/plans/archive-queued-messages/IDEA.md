---
slug: archive-queued-messages
status: draft
mode: thorough
created: 2026-12-11
---

# Archive threads with queued messages

## What we're building

Show a warning when a thread has queued messages. Confirming Archive should let the thread move to Archive even if those messages are still queued.

## Why — the problem

A thread can stay in the active list after its pull request merges because Archive still sees messages waiting for delivery.

## What good looks like

Open Archive on a thread with queued messages. The existing confirmation warns that some messages may go undelivered, and the second tap archives the thread.

## Not doing

Changing when messages are delivered during normal use.

## Constraints

Use the existing two-tap confirmation.

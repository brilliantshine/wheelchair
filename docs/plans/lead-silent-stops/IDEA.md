---
slug: lead-silent-stops
status: confirmed
mode: thorough
created: 2026-12-05
---

# Trace delayed turn-end notifications

## What we're building

Record when a Claude or Codex turn-end hook runs, when the machine first receives it, and when Wheelchair applies it. Use the same turn identifier at each point so we can follow a notification that takes longer than expected.

## Why

We saw a Codex turn stay active in Wheelchair for 102 seconds after Codex recorded completion. Another turn took 47 seconds to clear while a worker result was waiting. The current records show the gaps but cannot say where the notifications spent that time.

## What good looks like

- When another turn clears late, its three timestamps show which stretch of the notification path took time.
- A turn-end notification sent straight through and one delivered from the offline spool can both be traced.
- The log contains timestamps, event labels, and identifiers. It leaves chat and tool contents private.

## Not doing

A breakdown of relay retries or hub lock wait, automatic hook recovery, and automatic lead follow-through. Automatic lead follow-through has its own thread. We will use the trace to identify the next fix.

## Constraints

Recording timing must leave hook delivery, retries, turn state, and queue behavior intact. Logging is best effort.

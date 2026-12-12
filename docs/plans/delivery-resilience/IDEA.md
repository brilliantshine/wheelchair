---
slug: delivery-resilience
status: confirmed
mode: thorough
created: 2026-12-12
---

# Keep one stuck thread from delaying the others

## What we're building

Keep events and cards moving across threads when one delivery stalls. Recover when the app misses that a lead is ready, and show when delivery itself needs attention. Trace the failed Mockups worker launches and identify a safe way to retry those launches.

## Why — the problem

Claude, Antigravity, and Codex leads appeared busy even after the machine marked them ready. A timed-out event from another thread delayed the ready notice and held the user's first message. Replaying the notice immediately cleared the busy status, but the cause of the missing acknowledgment remains open. The event queue now moves on to other threads after a retryable failure. Pending cards can still hold up later cards for other threads.

The older report of repeated whole-board reads predates the thread-scan fixes. The Mockups worker launch still timed out on a retry, and the roster answered two seconds later without showing a new worker. Whether that timeout and the delayed verifier report share a cause is open.

## What good looks like

- With delivery forced to time out in one thread, another thread can start and receive its first message. When the stalled thread recovers, its queued work arrives in order and without duplicates.
- The app acknowledges events once safely recorded and runs follow-up delivery separately. Completions that require a transcript keep their current bounded report read. Retry attempts have clear time limits.
- The app can recover a missed ready notice from the machine's current state. It distinguishes a working lead from stuck delivery.
- If an Unstick action is useful, it rechecks the lead and retries the specific blocked delivery while preserving queued messages and attachments.
- The Mockups investigation traces an authorized launch through the hub and machine, checks for related failures on other threads or machines, and demonstrates safe retry and a recovery path.

## Not doing

- Changing the Mockups popup or taking over its remediation work.
- Recovering verifier reports when their exact transcript source is missing or unreadable. Moved to **Recover missing verifier reports** (thread `bec032e67c26`).
- Moving ordinary transcript-backed report reads after event acknowledgment. Moved to **Move transcript-backed report reads out of event intake** (thread `bf57f249f56e`).

## Constraints

- Preserve queued messages and attachments, the order required within a thread, and existing delivery guarantees through retries.
- Verify launch retry without creating duplicate workers.

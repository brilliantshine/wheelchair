# Session runtime: selected ordering and state

Checked against: `420b4c51699f62dc876ee6b658d4446a2c0179b9` (origin/main). Files covered: `viewer/app/sessions.js`, `viewer/app/hub.js`, `viewer/test/app-message-start-recovery.test.js`, `viewer/test/app-lead-messages.test.js`.

A start is checked and reserved, saved, dispatched and settled. An input is enqueued and saved, then delivery selects its head; a machine result or later event updates the same session. A retry reconciles saved receipts and deferred completions before dispatching further work (`viewer/app/sessions.js:1180`, `viewer/app/sessions.js:1450`, `viewer/app/sessions.js:1816`, `viewer/app/sessions.js:5836`, `viewer/app/sessions.js:6094`).

```text
start -> save reservation -> machine -> settle
input -> queue -> save -> delivery -> machine -> result/event -> save
                            ^                       |
                            +---- retry/reconcile --+
```

## State with module lifetime

| Value | Creation, access, release |
|---|---|
| `defaultTraceLogger` | Starts null; `traceLoggerFor` uses `hub.traceLogger` or initializes once, with no explicit reset (`viewer/app/sessions.js:45`). |
| `limitRoomAsked` | WeakMap by hub, holding per-thread/session/limit timestamps; `limitRoomDue` removes expired entries and suppresses another request for one minute (`viewer/app/sessions.js:1983`). |
| `splitStates` | WeakMap by hub; `splitState` creates inflight and wake maps (`viewer/app/sessions.js:2096`). `runSplitJob` clears its own inflight entry after fenced settlement, even on failure, and schedules a wake (`viewer/app/sessions.js:2531`). |
| `activeWatchCalls` | WeakMap by hub; `tickMessageStart` checks and adds chain IDs before a machine call and removes them in `finally` (`viewer/app/sessions.js:2781`, `viewer/app/sessions.js:2862`). |
| `rosterWork` | WeakMap by hub; `pollDead` creates machine/thread promise maps and cursor, limits concurrent slots to 32 and removes promises in `finally` (`viewer/app/sessions.js:5524`). |
| `queueRetrySlots` | WeakMap by hub; `retryQueues` stores per-thread promises and rotating cursor, limits slots to 32 and removes each when finished (`viewer/app/sessions.js:6092`). |

These are distinct instances per loaded module, not durable thread data. Splitting code into multiple copies would change their coordination. The table does not inventory all object fields or all users.

## Ordering and evidence

- `enqueue` preserves unresolved pinned entries and restart context when inserting at the front, otherwise puts ordinary messages before an unreserved follow-update; it mirrors the queue to `thread.queues`, saves by default, checks archive, then calls `deliver` (`viewer/app/sessions.js:1816`). FIFO after an enter-only recovery is exercised at `viewer/test/app-message-start-recovery.test.js:268`; cross-thread pending order at `viewer/test/app-lead-messages.test.js:231`.
- Enrolled delivery assigns/reuses `submit_id` and saves its reservation before the machine call (`viewer/app/sessions.js:2205`, `viewer/app/sessions.js:2258`, `viewer/app/sessions.js:2329`). `runSplitJob` dispatches outside the thread lock and reacquires a coordinated lock, reloads and checks the target, launch identity, queue head and submit identity before applying a result (`viewer/app/sessions.js:2505`, `viewer/app/sessions.js:2531`).
- `retryQueues` reconciles receipts and deferred completion before collecting/delivering work under `withCoordinatedThread`; its collected machine jobs run after the lock is released (`viewer/app/sessions.js:6132`, `viewer/app/sessions.js:6160`, `viewer/app/sessions.js:6175`). The hub timer defaults to five seconds and tracks runs for shutdown (`viewer/app/hub.js:100`, `viewer/app/hub.js:193`, `viewer/app/hub.js:243`). Retry timing after hub rebuild is exercised at `viewer/test/app-message-start-recovery.test.js:436`.
- `reconcileLeadThread` feeds recovered completion back through `event`, keeping delivery disabled, then reconciles receipts, deferred completions, outgoing follow-through and queue migration before saving (`viewer/app/sessions.js:5836`, `viewer/app/sessions.js:5902`, `viewer/app/sessions.js:5930`).

## Event phases (preliminary)

`event` spans `viewer/app/sessions.js:3820`–`4750`; the repository's own size algorithm measures 893 own lines. These boundaries are observations, not a proposed implementation.

| Lines | Ordered phase |
|---|---|
| 3821–3956 | Load/authenticate, duplicate and stale launch checks, recovery staging, archive/idle handling, succession and early returns for internal-agent and step/context events. Several branches save before returning. |
| 3957–4148 | Derive `type`, `turnEnded`, tracked submission and stale-turn/launch/hold predicates; defer unsafe completion and handle readings, generation and limit evidence. These locals feed later phases. |
| 4149–4395 | Handle downgrade, limits, failed turns, switch failure and ready; may enqueue follow-up without saving or delivering yet. |
| 4396–4530 | Turn-ended handling, reports, children, quiet and related state transitions. |
| 4531–4692 | Compact/prompt handling, delivery-id and turn sequence bookkeeping, receipt and completion settlement, planning/follow-through and compaction decisions. |
| 4693–4750 | Optional continuation is queued without immediate save or delivery; save thread, perform post-save work, schedule switch or recovery, and deliver eligible targets unless deferred. |

The shared locals include `target`, `deliveryTargets`, `type`, `turnEnded`, `effectiveStaleTurnEnd`, `legacyCompletion`, `pendingSwitch`, `promptResult`, and `appliedTurnEnd` (`viewer/app/sessions.js:3957`, `viewer/app/sessions.js:4110`, `viewer/app/sessions.js:4536`, `viewer/app/sessions.js:4573`). Early phase returns, the final save before delivery, and delayed dispatch are observable control flow and must be retained (`viewer/app/sessions.js:3830`, `viewer/app/sessions.js:4694`, `viewer/app/sessions.js:4726`).

## Call cycles (selected)

- `enqueue` → `deliver` (`viewer/app/sessions.js:1868`); `deliver` → `settleExpiredLimit` (`viewer/app/sessions.js:2939`); `settleExpiredLimit` → `enqueue` (`viewer/app/sessions.js:2029`). Options gate the return edge.
- `deliver` → `deliverEnrolled` → `applyEnrolledResult` → `event` → `deliver` (`viewer/app/sessions.js:2998`, `viewer/app/sessions.js:2338`, `viewer/app/sessions.js:2408`, `viewer/app/sessions.js:4726`). Branches and options gate these calls.
- `retryQueues` → `reconcileLeadThread` → `event` → `deliver` (`viewer/app/sessions.js:6132`, `viewer/app/sessions.js:5841`, `viewer/app/sessions.js:4726`); reconciliation passes `deliver: false`, so this is a static call path rather than an unconditional runtime cycle.

## Not checked

- Complete shared thread/session field readers, writers and clearing paths; all edges and cycles; all ordering tests; full event branch and side-effect trace; the remaining large functions.

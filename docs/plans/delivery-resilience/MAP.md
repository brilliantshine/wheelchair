# Map: delivery resilience

Checked against `90c8beafbaec339d408874c2dde23b67ce53844a` (origin/main, this thread's start). Detail, line numbers and test seams: [machine-hub-delivery-spools](../../maps/machine-hub-delivery-spools.md). Older maps ([message delivery runtime](../../maps/message-delivery-runtime.md), [viewer thread scans](../../maps/viewer-thread-scans.md)) are stale in the files below and are historical context only; the points I re-checked are named in the spools map.

All evidence is from reading code and read-only local state. Times are UTC; the machine's journal prints local time (UTC-8), so 07:12-07:15 UTC is `23:12-23:15` on Dec 11 there. I started, stopped and replayed nothing.

## Flow today

```text
hook / ready / step -> machine spool/events --\
agent card          -> machine spool/cards  ---+-> serial drain, 5 s per request -> hub route
                                               |        2xx delete | 4xx rejected | else retry
hub: withThread(thread) { record + save; deliver follow-ups (machine submit) } -> answer
hub tick 5 s: retryQueues -> canDeliver (needs ready) -> deliver
UI: "working" = live && ready && turn_ended === false
```

## What matters for this change

1. **Event isolation is partial.** #362 pauses only the failed thread's later events; the loop is still one request at a time with a 5 s wait per stalled thread (`machine/service.js:4424-4490`). N stalled threads cost N x 5 s before later files go.
2. **Cards are not isolated at all.** The same loop `break`s on the first transient card failure because cards have no thread id in it (`:4489`), though the spooled card carries `thread_id`. Worse, the card route awaits that drain (`:6112-6114`), and `done`, `package_done`, `lesson`, `permit`, `post_verify`, `resolve`, `disposition` return 503 immediately while **any** card is spooled (`:6126`). One thread's stuck card fails those calls for every thread. This is the "pending cards hold up later cards" blocker, and it is wider than the IDEA says.
3. **The hub acknowledges after delivering.** `sessions.event` saves the event and its delivery id, then runs `deliver` (a machine submit with evidence wait) before answering, under the thread lock (`viewer/app/sessions.js:2846-2861`, `viewer/app/hub.js:368`). A slow submit makes the machine time out at 5 s on an event the hub already recorded; the retry gets `duplicate` (`:2323`) and the lost ack only delays the file. A ready that waits behind an earlier slow event of the same thread, or behind any other holder of that thread's lock, is held the same way. "Acknowledge once recorded, follow up separately" means moving step 3 off the response path; dedupe (`delivered_ids`, last 500 per thread) already makes the repeat safe.
4. **A missed ready is never re-derived.** The machine emits `ready` once (`machine/service.js:2888`); the hub sets `ready` only from that event (`viewer/app/sessions.js:2684`; succession and recovery have their own setters). `pollDead` already fetches the machine's session list every 10 s but uses only liveness and ids (`:3365-3388`). The list is the session record, so it carries the machine's own status; the field set was not enumerated. A reconcile can read it there, without a new route. It must go through the same generation checks the event uses (`:2419`).
5. **"Busy" cannot say why.** The UI reads three flags (`viewer/pages/thread.js:867`). The queue, `delivery_error`, `pending` receipts and `prompt_hold` exist per session in the thread record but are not in the list summary (`viewer/app/polling.js:20`). A stuck-delivery signal needs a derived field: a lead with `ready` false while the machine says ready, or a non-empty queue head older than a limit with no hold reason. `lead-receipt-recovery.md` explains why "pending with Enter attempted" has no exit; that is a different stuck state and a different action.
6. **Unstick must recheck, then retry only that delivery.** The safe targets are all idempotent: replay a ready with a fresh `delivery_id` only if the machine's own record says ready (the user's manual replay cleared busy); call `deliver` for the head (same `submit_id`, machine fences a repeat: `docs/maps/lead-receipt-recovery.md`); never drop or reorder `session.queue` entries or attachments. Reuse `canDeliver`; do not add a second set of holds.
7. **Wider blockers outside the drain** (found, not all fixed by #362): per-thread `withThread` has no wait limit or owner (`viewer/app/hub.js:235`), and `pollDead` waits on each thread's lock in turn (`sessions.js:3378`). The machine's `withThreadLock` is also unbounded and is held by image copy and comparison intake (`machine/service.js:681`, `:908`, `machine/lib/comparison-runtime.js:106`).

Two-thread regression: use the existing machine seam, a fake hub that stalls by `thread_id` (`machine/test/service.test.js`, test added by #362). Extend it with cards, a direct-relay card kind, and a stalled thread's ready. For the full path use `viewer/test/helpers/app-machine.js` with a delaying submit. Order within a thread and duplicate-free replay are asserted by filename order and `delivered_ids`.

## The Mockups incident (thread `4d7c0ee02ff3`, build verifying)

The brief is `docs/plans/mockups-popup/REMEDIATION-1.md` on `wc/4d7c0ee02ff3` (read, quoted below). Hop by hop:

```text
wc.js session start (T2, attempt mockups-popup-remediation1-T2) 07:12:55
 -> machine /v1/agent/session -> forwardSession: try (5 s) x ~15, 1 s gaps, 90 s window
 -> hub /api/machine/session -> threadBySession -> withThread(4d7c0ee02ff3) -> startSession -> machine /v1/sessions
CLI: "hub unavailable" at 07:14:28 (93 s). list at 07:14:42: ok in 2 s.
```

- **93 s is the signature.** `retryWindow` 90 s plus one last 5 s try (`machine/service.js:4992-5010`). The hub answering 4xx or 500 would have ended the call at once with its reason. So for 93 s every try timed out, was refused at the socket, or came back 502-504. The CLI's own retry wrapper adds nothing visible here (`viewer/app/wc.js:277`). The machine logs nothing about forward attempts, so the per-try outcome is unknown.
- **No lock or hub service evidence exists for that window.** The viewer journal has no line between 22:54:58 and 23:15:28 (local) and then restarts at 23:22:49; the machine journal for 23:12-23:15 holds only the 3-second `screen teardown failed: wcscreen-6737bff79915-dac98b9e3e0d.slice` loop (49 lines in 3 minutes) and no session or timeout line. Neither service logs requests.
- **`list` succeeding proves less than it seems.** `list` also goes through `withThread` for the same thread (`viewer/app/sessions.js:3007-3039`, `viewer/app/hub.js:369-382`). If the lock had been held for the whole 93 s, the 2 s `list` fits only if the holder had finished by 07:14:40. If the lock was free, then the hub took more than 5 s on start before the lock or inside `startSession` (a machine call allowed 60 s, `sessions.js:367`), and abandoned retries kept running. I cannot tell which from available evidence.
- **Abandoned requests are not cancelled.** Each timed-out try leaves a hub request queued on the thread lock; they resolve as `duplicate` or start work later (`sessions.js:3058-3070`). With about 15 tries per CLI call and several calls, the lock queue for this thread can grow faster than it drains. That is a hypothesis; no instrument shows queue depth.
- **Current hub record agrees nothing was started.** Read-only on the thread file (modified 08:05 UTC, so the thread is live): no session with attempt `mockups-popup-remediation1-*`, no `unanswered_start`, sub-lead and verifier ready; roster has T1-1 and T1-2 ended, plus an ended `worker-2` with 2 queued `session` entries (06:02:57, 06:07:33) that were never delivered. Absence is consistent with no try ever reaching `startSession`, but I did not verify when a failed start would be recorded, so it does not prove that.
- **The verifier report shares the hub session route.** Comparison builds use `verification-open` / `verification-omit` and report registration through the same machine-to-hub path; registration is retried by `retryQueues` with 5 s hub-to-machine calls (`sessions.js:3743-3748`). The machine's comparison journal (`~/.local/state/wheelchair/comparisons/journal.json`) was last written 06:37:27 UTC and holds only two reports for this thread (workers T1-1 and T1-2; no verifier report). That matches "report never reached comparison intake" and a shared failure on the hub-bound path, but also matches the verifier simply not having registered yet. Shared cause: **plausible, not shown.**
- **Other threads:** the viewer's own applied-trace log shows the same class of delay elsewhere on this machine today: Stop events applied 11.6 s, 11.3 s, 8.1 s, 5.9 s and 3.8 s after the machine received them in threads `78a08549b954` and `b290a6881e3e`, between 05:17 and 05:40 UTC, and 2.0 s at 07:15:30 for `b290a6881e3e`. Those exceed the machine's 5 s timeout, so they probably also timed out and were retried; no log says so. The trace logs only turn-end events (`viewer/app/sessions.js:2846`). `hearth` is the only machine in `machines.json`; no other machine can be checked. All machine spools are empty now.
- **Not the cause, as far as read:** machine `hub_url` is `http://127.0.0.1:7373/wheelchair`, a direct loopback URL, not the tailnet proxy, so no proxy 502s. Spool rejection is not involved: no rejected `ready` for a live thread.

### Instrumentation that isolates the hop (small, no behavior change)

1. Machine `forwardSession`: log per try `{attempt_id, action, try, ms, outcome: timeout | ECONN* | status}` (nothing logs today).
2. Hub `withThread`: log wait time, hold time and a label (route/action) when either exceeds 1 s; expose queue depth per thread in a diagnostics route. Log request received/finished for `/api/machine/session` and `/events` with ids, so "never arrived" and "arrived and was slow" separate.
3. An event-loop lag sample in the viewer (`setInterval` drift, logged over 250 ms). The viewer had used 9 min CPU and 822 MB peak by its restart at 23:22:49; a blocked loop looks identical to a refusal from the machine.
4. Machine log of the real 4xx `detail` (see lost reason in the spools map).

### What to reproduce with isolated services (never the live ones)

Start a throwaway hub and machine with their own `--port` / state roots, as `viewer/test/helpers/server.js` does. Then: (a) hold one thread's lock for 20 s while firing `session start` with a fixed `attempt_id`; check tries, queue growth, and that the later duplicate returns `duplicate: true` with one session; (b) make `startSession`'s machine call take 8 s and check that the retry loop creates one session and no unanswered duplicate; (c) the two-thread case above. Unknowns to settle: which of timeout/refused/502-504 occurred, whether the thread lock was held, who held it.

### Safest recovery for the owning build (steps only; I did not run them)

1. Do not start anything yet. Read the roster (`session list`) and confirm no worker with attempt `mockups-popup-remediation1-T2/T3` and `unanswered_start` absent. The attempt ids are the idempotency key; keep them (`sessions.js:3058`).
2. Wait for the thread to be quiet: no verifier or sub-lead turn running (the sub-lead and verifier were mid-turn 07:15-07:22 UTC) so events do not queue on the lock.
3. One launch at a time, same attempt id, T2 then T3, each with the same saved brief. After a failure, re-read the roster before the next try: if a session appeared it is that attempt's duplicate, not a new one. Never mint a new attempt id before the roster shows no session for the old one.
4. If a start keeps failing, do not restart services from the build. The user restarts the viewer from the canonical clone only after capturing the instrumentation above; a restart drops the lock queue and the stalled requests, which is the likely recovery but destroys the evidence.
5. The verifier report: re-emit only after the hub path answers; confirm with `comparison-status`, as the brief did. The popup thread is unmerged and stays untouched here.

## Can this ship as one feature?

Yes, as one plan with three ordered slices; one PR is reasonable because each slice is small and the first two share `machine/service.js` and `sessions.js`.

1. **Machine drain**: per-thread isolation for cards (group by `thread_id`, keep per-thread order), bounded parallel or skip-ahead per thread, card route not waiting on another thread's drain, direct-relay kinds not failing on another thread's stuck card. Test: two-thread fake hub.
2. **Hub ack-first and ready reconcile**: answer the event once saved, deliver in the background, reconcile `ready` from the machine session list in `pollDead`, add the stuck-delivery signal and the Unstick route and button. Depends on slice 1 only for the end-to-end test; Unstick depends on the signal.
3. **Instrumentation and the Mockups write-up**: the four log additions above; no product change. It should land first or alongside, because it gives the evidence the other two lack.

Things that would force a split: changing `withThread` semantics (wait limits, cancel on disconnect) touches almost every hub route and should be its own plan.

## Not checked

`deliver` internals beyond the call site; every `canDeliver` hold; the exact field set of the machine session list; viewer event-loop timing; GitHub, browser rendering and the Unstick UI design; why events for fixture thread `t` appear in this machine's spool every 5 minutes; the unrelated `screen teardown failed` loop (49 lines in 3 minutes) and whether it loads the machine; the full #363 change (only the targeted session lookup was confirmed current; the pending project-lead-stop buckets were not re-read); other machines (only `hearth` exists); Mockups machine-side `start` path under comparison mode.

# Map: machine-to-hub spools, hub intake and session-start relay

Checked against: `90c8beafbaec339d408874c2dde23b67ce53844a` (origin/main and worktree HEAD, 2026-12-12).
Files covered: `machine/service.js` (spool, drain, `/v1/agent/cards`, `forwardSession`, `requestJson`, ready emission), `viewer/app/wc.js` (session retry), `viewer/app/hub.js` (`withThread`, `event`, `sessionRequest`), `viewer/app/routes.js` (`handleMachine`), `viewer/app/sessions.js` (`event`, `sessionRequest`, `retryQueues`, `pollDead`), `viewer/app/threads.js` (`threadBySession`), `viewer/app/machine-client.js`, `viewer/pages/thread.js` (`leadWorking`), `machine/API.md` spool section.
Supersedes nothing. [message delivery runtime](message-delivery-runtime.md) (checked at `91316a22d`, stale in `machine/service.js`, `sessions.js`, `hub.js`, `routes.js`) and [viewer thread scans](viewer-thread-scans.md) (checked at `be105cff3`, stale in `hub.js`, `sessions.js`, `state.js`, `threads.js`) were **not** re-verified here beyond the two points named at the end.

```text
event / card -> machine spool file -> drain (5 s timer or inline) -> POST hub /api/machine/{events,cards}
                                                                       |
                       2xx: delete file       4xx: spool/rejected      timeout / 5xx: file stays
hub events route -> withThread(thread) -> record + save -> deliver follow-ups -> HTTP answer
agent session call -> machine /v1/agent/session -> forwardSession loop (5 s per try, 90 s) -> hub -> withThread
```

## Spool and drain (machine)

- **Write.** `spool(kind, payload)` writes `spool/<kind>/<15-digit ms>-[<order>-]<delivery_id>.json` atomically; events add a counter so same-millisecond events keep order (`machine/service.js:4340-4358`). Files are sorted by name on drain, so order is spool time (`:4426`).
- **Timer.** Every 5 s both kinds drain; each also drains after hook events and on startup (`:580`, `:6245`, `:4858-4866`). One drain per kind runs at a time and later callers get the running promise (`:4369-4377`).
- **One send.** `requestJson` has a **5 s socket timeout** (`:485-502`). A file is deleted on 2xx; a 4xx moves it to `spool/rejected/<kind>/`; a timeout, connection error or 5xx keeps it (`:4466-4490`). `drainSpoolNow` is serial: one request at a time.
- **Isolation (#362, `7f1cf0c3e`).** For events, the thread id comes from the payload or the session; after a retryable failure that thread is added to `pausedThreads` and its later files are skipped, but other threads' files still go (`:4424-4431`, `:4489-4490`). Cards have **no thread id in that code**, so `if (!threadId) break` ends the whole card drain at the first transient failure (`:4489`), although each spooled card payload does carry `thread_id` (`:6135-6136`).
- **Other blockers left, from reading the code:**
  - Each paused thread still costs one full 5 s wait inside a serial loop. N stalled threads delay later files by about N x 5 s in that pass.
  - `prepared.deferred` (`:4438`) and a tracked `prompt-cleared` that is not yet applied (`:4478`) `continue` without pausing the thread, so a later file of the same thread can overtake it. Not shown to matter in practice.
  - Unprepared files run the full hook handler inline before sending (`:4434-4441`), which takes session and hook locks.
  - A card POST first awaits a full card drain when anything is spooled (`:6112-6114`), so one agent's card call waits behind another thread's stalled card.
  - `done`, `package_done`, `lesson`, `permit`, `post_verify`, `resolve`, `disposition` are never spooled: they relay directly with a 30 s timeout and return 503 at once if **any** card is still spooled (`:6116-6129`). One stuck card for thread A therefore fails these for every thread. `gallery` is also direct, 30 s (`:6040`).
- **Lost reason.** On a 4xx the machine logs `body.error` (`:4480`). The hub's JSON is `{error: <code>, detail: <message>}` (`viewer/server.js:1319-1321`), so rejected spool items log the code `app-error` and lose the message. On this machine 253 events sit in `spool/rejected/events`: 246 are `idle-blocked` for a fixture thread `t`, 4 are Dec 10 `ready` events for archived threads (expected refusals), 3 `turn-ended`. None is a `ready` for a live thread.
- **Cards ordered.** `machine/API.md:134-136` and the card route say cards go in queue order; a test pins it for one session (`machine/test/service-core.test.js:490`).
- **Fence.** An archive fence starts both drains without waiting and reports how many cards remain for that session (`:778-790`).

## Hub intake of one event

`POST /api/machine/events` -> `hub.event` -> `withThread(thread_id, sessions.event)` (`viewer/app/routes.js:998`, `viewer/app/hub.js:368`).

1. `delivered_ids` (last 500 per thread) answers a repeat with `{duplicate: true}` before anything else (`viewer/app/sessions.js:2321-2334`). Prompt events have their own replay rule.
2. State changes are applied, the delivery id is appended and the thread is saved (`:2750-2760`, `:2846`). The "applied" timing log is written here (`:2847`).
3. **Then, inside the same request and the same thread lock,** `deliver` runs for each target that became deliverable: a machine submit with paste, Enter and evidence wait (`:2861`; `deliver` is [message delivery runtime](message-delivery-runtime.md)). The HTTP answer is sent only after that.
4. So the machine's 5 s timeout can fire after the event was recorded. The machine retries the same file; the hub answers `duplicate` immediately (after waiting for the lock), and the file is finally deleted. The submit is not retried by that path; only the 5 s `retryQueues` tick (`viewer/app/sessions.js:3807`) retries it.
5. Rejection model on the hub: `ready` and `switch-failed` for a confirmed-archived thread are recorded and ignored (`:2338-2342`); a stale `pane_generation` `ready` is dropped with `{ok: true}` (`:2419`).

## Ready, "busy", and what the hub never asks

- **Machine side.** `checkReady` emits one `ready` event when the pane is ready (`machine/service.js:2808`, emit at `:2888`) and not again.
- **Hub side.** Only the `ready` event handler sets a session's `ready` (`viewer/app/sessions.js:2684`); other setters are succession/recovery paths (`viewer/app/succession.js:244`, `:1231`, `viewer/app/lead-recovery.js:528`). Delivery requires `ready` (`canDeliver`).
- **"Busy" in the thread page** is `live && ready && turn_ended === false` over the thread's leads (`viewer/pages/thread.js:867`, used at `:5253`). The summary route sends only `name, role, live, ready, turn_ended, created_at` per session (`viewer/app/polling.js:20`, `viewer/app/routes.js:1107`). Nothing in the payload separates "turn running" from "turn end not recorded". The thread list/agents view says working when `turn_ended !== true` (`viewer/app/agents.js:167`).
- **Reconciliation that exists:** `pollDead` (10 s) already calls machine `GET /v1/sessions` per machine and reads cli session ids and liveness, **never `status`/`ready`/turn fields** of the answer (`viewer/app/sessions.js:3365-3388`). The answer is the machine's session record minus a list of private keys (`machine/service.js:5088-5092`, `:287`), so its field set is wide; I did not enumerate it. The idle backstop synthesises a turn end for adapters with `idleTurnState` (see message delivery runtime). No path re-derives a missed `ready`.

## Session start relay (CLI to hub)

```text
wc.js session start -> machine /v1/agent/session -> forwardSession loop -> hub /api/machine/session
   (no client timeout;                  (5 s per try, 1 s gap, 90 s window)        -> threadBySession
    retries only on 503, 90 s)                                                       -> withThread(thread): sessionRequest
                                                                                      -> startSession -> machine /v1/sessions (60 s)
```

- CLI `request` has no timeout; it retries only on a 503 answer or a thrown error for 90 s (`viewer/app/wc.js:12-13`, `:277-288`).
- `forwardSession` retries on timeout, connection error or HTTP 502-504, for `retryWindow` 90 s with 1 s gaps; any other status, 4xx **or 500**, ends at once with the hub's `detail` (`machine/service.js:4992-5010`, `:578-579`). It logs nothing.
- Hub: `threadBySession` uses the thread id in `wc-<id>-...` names, falling back to a full scan only for names without one (`viewer/app/threads.js:161-174`); this is the #363 fix, confirmed current. Then `sessionRequest` runs wholly under `withThread(thread.id)` (`viewer/app/hub.js:369-382`) except `verification-open` and `verification-omit`, which run before the lock.
- `withThread` is a bare promise chain: no wait limit, no cancel when the client disconnects, no owner label (`viewer/app/hub.js:235-246`). A request the machine abandoned after 5 s still runs when it reaches the front.
- Start is idempotent on `attempt_id`: a live session with that attempt returns `duplicate: true`; an unanswered one is resumed (`viewer/app/sessions.js:3058-3070`).
- A 90-93 s failure total equals `retryWindow` plus one last 5 s try. It means **every** try timed out or got a connection error/502-504; a hub 4xx/500 would have returned at once.

## Machine thread lock

`withThreadLock` is also an unbounded chain (`machine/service.js:681-691`). Users: image/file copy for cards (`:908`), comparison intake/publish/omit (`machine/lib/comparison-runtime.js:106`, `:125`, `:140`), archive/succession and restart cleanup (`:737`, `:848`, `:3923`, `:4112`, `:5293`).

## Test seams

- Machine drain with a fake hub that stalls by `thread_id`: `machine/test/service-archive-and-journal.test.js`, `machine/test/service-core.test.js`, `machine/test/service-hooks-and-restart.test.js`, `machine/test/service-modes-and-accounts.test.js`, `machine/test/service-succession.test.js`, `machine/test/service-uploads-and-handoff.test.js`, `machine/test/service-worktrees.test.js`. The event-timeout isolation test is `machine/test/service-uploads-and-handoff.test.js:402` (added by #362). Card spool order: `machine/test/service-core.test.js:490`. `forwardSession` windows: `machine/test/service-worktrees.test.js:171`, `machine/test/service-worktrees.test.js:275`, `machine/test/service-worktrees.test.js:312` (set `retryWindow`/`retryDelay`).
- Real machine plus fake tmux and a real HTTP hub double: `machine/test/lead-delivery-integration.test.js` (`setupService`). Hub-side app with a machine double: `viewer/test/helpers/app-machine.js` (delay support in `waitDelay`).

Not checked: browser rendering, every `canDeliver` hold, `deliver` internals, `viewer/app/state.js` write cost, Windows bridge paths, comparison journal internals.

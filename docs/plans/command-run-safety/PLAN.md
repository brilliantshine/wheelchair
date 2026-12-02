---
slug: command-run-safety
status: verifying
created: 2026-12-01
---

# Safe recovery and archive handling for Run a command

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows. **Map:** `MAP.md` and `docs/maps/user-command-surfaces.md`.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is thorough | Collin picked Thorough on the mode card | user |
| 2 | No designer mockup: the unconfirmed-start state reuses the existing Run a command card layout and button row | Trivial visible change; matches Decision 8 in `user-run-commands` | defaulted |
| 3 | Definitive machine refusals on start (HTTP 4xx such as 400, 401, 403, 404, 422) move the card from `starting` to `failed` with the machine's error rather than leaving it stuck retrying | Only a lost reply, timeout, or 5xx is ambiguous; a clear 4xx means the machine did not start the command | defaulted |
| 4 | Overlap with 4a43351700e5: keep lost-reply recovery and archive safety in this plan; 4a43351700e5 is not doing lost-reply recovery or archive safety (it is doing Stop/cancel, live output, waiting-card expiry, and withdrawn-press error order on the same Run a command files) (overlap card 89a28513-4d78-4fb8-8b5e-5d168bb1f6b3) | Collin picked "Keep the plan as it is"; the two scopes are complementary and whichever merges second rebases on the first | user |
| 5 | From `starting`, Decline asks the machine first: if never started, the machine durably blocks that card id and returns `declined`; if already running/finished, the card adopts that real state. If the machine cannot confirm it and at least 11 minutes have passed since the latest Run dispatch, Decline succeeds locally | Prevents declining a running command while letting Collin back out cleanly once the machine is reachable or after any possible 10-minute run has timed out | user |
| 6 | Archive is refused while any command on the thread is `running` (checked on both hub and machine) or `starting` within 11 minutes of the latest Run dispatch | Commands run at most 10 minutes; refusing archive avoids deleting the checkout under a running or starting command | user |
| 7 | Machine `start` and `archive` serialize through `commands`'s queue + `closingThreads`/`archivingThreads`/`archivedThreads` (keeping `POST /v1/commands/start` outside `withThreadLock`), and `start` refuses archived/archiving threads (409) even when a checkout is retained | Keeps `start` from queueing behind slow git/session locks and prevents a queued `start` from spawning after an archive that kept the worktree | review-round-1 |
| 8 | On a retry (`run` from `starting`), only `400`, `409`, and `422` (codes `commands.start` actually returns after checking `entries` and `finished`) move `starting` to `failed`; `401`, `403`, `404`, and other 4xx on a retry leave the card in `starting` with a 502 error | A rotated secret (401) or misrouted/missing-endpoint 404 on retry does not prove the earlier dispatch failed | review-round-2 |

## Spec

### Summary

Adds two safety mechanisms to the `command` (**Run a command**) card:

1. **Unconfirmed-start (`starting`) state:** Pressing **Run** persists `state: 'starting'` and `starting_at` before calling the machine. If the reply is lost (transport error, timeout, 5xx, or non-JSON/invalid body), the card stays `starting` across reloads so neither Collin nor the lead can silently decline a running command. Definitive machine refusals on start move `starting` to `failed`. From `starting`, Collin sees "Starting…" during the first 10 s if no error occurred, or "Couldn't confirm it started" after a failure/10 s, with **Try again**, **Decline** (which asks the machine to confirm-and-block first, or falls back to a final local decline 11 minutes after the latest dispatch), and **Talk about it**.
2. **Archive guard:** Archiving a thread is refused on the hub before any state mutation while any `command` card is `running`, or `starting` within 11 minutes of its latest dispatch (`starting_at`). The machine's archive endpoint also checks its command store atomically before touching uploads, sessions, or worktrees, and `start` refuses archiving/archived threads even when a checkout was retained. When archive succeeds past the 11-minute cutoff, any stale `starting` card settles locally to `declined`.

```mermaid
flowchart TD
  W[Command card waiting] --> R[Collin presses Run]
  R --> S[Hub saves starting and starting_at]
  S --> M{Machine start reply?}
  M -- running or finished --> U[Card adopts real state]
  M -- definitive 4xx refusal --> F[Card moves to failed]
  M -- lost reply, timeout, or 5xx --> ST[Card stays starting, 502 shown]
  ST --> TA[Try again: refresh starting_at and re-send]
  TA --> M
  ST --> D[Decline: ask machine to confirm and block]
  D --> DM{Machine decline reply?}
  DM -- never started --> DEC[Machine blocks id, card declined]
  DM -- running or finished --> U
  DM -- unreachable or 404 --> CUT{11 min since latest Run?}
  CUT -- yes --> LDEC[Final local decline]
  CUT -- no --> WAIT[Stay starting, show minutes left]
```

```mermaid
flowchart TD
  A[Archive requested on hub] --> HC{Any command running, or starting under 11 min?}
  HC -- yes --> HR[Refuse 409 before any thread mutation]
  HC -- no --> MC[Call machine archive]
  MC --> MG{Machine command queue: any running for thread?}
  MG -- yes --> MR[Refuse 409 before touching uploads or worktree]
  MG -- no --> CL[Mark thread closing and archive]
  CL --> FIN[Settle stale starting cards to declined and save archived]
```

### S1. State machine and retract (`viewer/app/cards.js`)

- Update `COMMAND_RANK` to `{ waiting: 0, starting: 1, running: 2, ran: 3, declined: 3, failed: 3 }`.
- `validCommandStatus(body, { allowDeclined = false } = {})`:
  - `POST /api/machine/command-outcome` continues to accept only `running`, `ran`, `failed` (`allowDeclined: false`).
  - Machine press responses (`commandStart` and `commandDecline`) accept `running`, `ran`, `failed`, and `declined` (`allowDeclined: true`).
- `retract` for `command` cards continues to require `target.state === 'waiting'`, refusing `starting`, `running`, and terminal states with 422 `the command is already ${target.state}`.
- `applyCommandState(hub, thread, cardId, status)`:
  - Rank check prevents moving backward or overwriting a terminal state (`next <= (COMMAND_RANK[card.state] ?? 0)` returns `false`).
  - Moving from `starting` to `running` or a terminal state (`ran`, `declined`, `failed`) works normally and queues at most one terminal message to the lead (none if `thread.archived`).

### S2. Hub presses and machine client (`viewer/app/threads.js`, `viewer/app/machine-client.js`)

- Constant `COMMAND_STARTING_CUTOFF_MS = 11 * 60 * 1000` (overridable on `hub.commandStartingCutoffMs` for tests). In normal use, a command runs at most 10 minutes + 10 s kill grace + 2 s drain (10 min 12 s < 11 min).
- `MachineClient` (`viewer/app/machine-client.js`):
  - `commandStart(machineName, body)`: on non-200 response from `passThrough`, attach both `error.machineAnswer = true` and `error.status = result.status` (in addition to `error.message`). Note: `passThrough` uses strict JSON parsing (`viewer/app/machine-client.js:41-43`), which resolves non-JSON 404 as `{ status: 404, body: {} }` and rejects other non-JSON responses without `machineAnswer`; those non-JSON failures are treated as ambiguous (`no answer`, 502, card stays `starting`).
  - Add `commandDecline(machineName, body)`: calls `passThrough(machineName, '/v1/commands/decline', 'POST', body, limit)` with the same `commandStartTimeout` (default 10 s) and timeout race; on non-200 attaches `error.machineAnswer = true` and `error.status = result.status` and throws.
- `pressCommand` (`viewer/app/threads.js`):
  - Allowed states: `waiting` and `starting` (else 409 `this command is no longer waiting`).
  - `talk`: allowed from both `waiting` and `starting`; queues `[card <id>] talk about: command request` to the latest live lead (409 `no live lead` if none), changes nothing on the card.
  - `run` (from `waiting` or `starting`):
    1. Record `const firstDispatch = card.state === 'waiting'`. Set `card.state = 'starting'` and `card.starting_at = Date.now()`, and save the thread (`await hub.save(thread)`) **before** calling `hub.client.commandStart`. Every retry from `starting` refreshes `card.starting_at = Date.now()` and saves before dispatching.
    2. Call `hub.client.commandStart(thread.machine, { id: card.id, thread_id: thread.id, command: card.command, cwd: thread.worktree })`.
    3. On 200 with a valid status (`validCommandStatus(status, { allowDeclined: true })`): apply via `applyCommandState` and return `{ queued: false, state: card.state }`.
    4. On a definitive machine refusal (`error.machineAnswer`):
       - When `firstDispatch` is true: any HTTP 4xx (`error.status >= 400 && error.status < 500`) proves the machine did not start the command.
       - When `firstDispatch` is false (a retry from `starting`): only `400`, `409`, and `422` prove the command was never reserved on the machine (those are the refusal codes `commands.start` returns after checking `entries` and `finished`). `401`, `403`, `404`, and other 4xx on a retry are treated as ambiguous (step 5).
       - For a definitive refusal, apply `{ state: 'failed', reason: error.message || \`machine refused start (HTTP ${error.status})\` }` via `applyCommandState` and return `{ queued: false, state: card.state }`.
    5. On any other failure (transport error, timeout, HTTP 5xx, non-JSON error body other than 404, invalid 200 body, or non-definitive 4xx on retry): leave the card in `starting` and throw 502 ``Couldn't confirm it started on ${thread.machine}: ${detail}. Try again.`` (where `detail` is `error.machineAnswer ? error.message : 'no answer'`).
  - `decline`:
    - From `waiting`: apply `{ state: 'declined' }` locally with no machine call (unchanged).
    - From `starting`:
      1. Call `hub.client.commandDecline(thread.machine, { id: card.id, thread_id: thread.id })`.
      2. On 200 with a valid status (`validCommandStatus(status, { allowDeclined: true })`): apply via `applyCommandState` and return `{ queued: false, state: card.state }`. (If the command already started or finished, this updates the card to `running`, `ran`, or `failed` instead of declining.)
      3. On any failure (transport error, timeout, invalid body, 5xx, or 4xx such as 404 on an older machine without `/v1/commands/decline`):
         - Compute `const cutoff = hub.commandStartingCutoffMs ?? COMMAND_STARTING_CUTOFF_MS` and `const elapsed = Date.now() - (card.starting_at || 0)`.
         - If `elapsed >= cutoff`: apply `{ state: 'declined' }` locally via `applyCommandState` and return `{ queued: false, state: 'declined' }`. Because `IDEA.md` allows at most one final outcome message per card, this local decline is final and any late outcome arriving if the machine later reconnects is ignored at equal rank (see Accepted Risks).
         - Otherwise compute `const mins = Math.max(1, Math.ceil((cutoff - elapsed) / 60_000))`, leave the card in `starting`, and throw 502 ``Couldn't confirm with ${thread.machine} whether it started (${detail}). Try again, or wait about ${mins} min to decline locally.``

### S3. Machine decline endpoint and atomic start/archive gate (`machine/lib/commands.js`, `machine/service.js`)

- `CommandRequests` (`machine/lib/commands.js`):
  - `start(input)` inside `this.change(...)`:
    1. Check `entries[id]` and `finished` first (idempotency — returns existing/remembered state before validation, archive, or `cwd` checks).
    2. Validate required string fields, 4096-byte command cap, and no NUL (400).
    3. Check `if (this.service.closingThreads?.has(input.thread_id) || this.service.archivingThreads?.has(input.thread_id) || this.service.archivedThreads?.has(input.thread_id))` → throw 409 `thread is archived` (so a queued start cannot spawn after archive wins, even when archive retained the checkout).
    4. Validate `cwd` is an existing directory (422).
    5. Reserve `entries[id]` as `running`.
    - Keep `POST /v1/commands/start`'s existing lock-free route handler (`machine/service.js:2899-2901` — do **not** wrap it in `withThreadLock`), so it never queues behind slow git or session operations.
  - Add `decline(input)`: serialized via `this.change(async (entries, finished) => ...)`:
    - Validate `input?.id` and `input?.thread_id` are non-empty strings (else throw 400 `invalid command decline request`).
    - If `Object.hasOwn(entries, id)`: return `resultOf(entries[id])` without modifying it.
    - If `finished.find(item => item.id === id)` exists: return that remembered result (without `id`).
    - Otherwise append `{ id, state: 'declined' }` to `finished` (trimming to the last 500 entries, persisted atomically) and return `{ state: 'declined' }`.
    - Because `start(input)` checks `finished` before reserving or validating, a later `start(input)` for a declined id returns `{ state: 'declined' }` and spawns nothing.
  - Add `beginArchive(threadId)`: serialized on `this.lock` **without** writing `command-requests.json` (it mutates neither `entries` nor `finished`, so no disk write can fail after incrementing `closingThreads`):
    - If any entry in `this.entries` has `entry.thread_id === threadId && entry.state === 'running'`: throw 409 `a command is still running in this thread`.
    - Otherwise increment `this.service.closingThreads` for `threadId` before resolving.
- `machine/service.js`:
  - Add hub-authenticated endpoint `POST /v1/commands/decline` calling `this.commands.decline(body)`.
  - In `archive(threadId, keep)`: right after `threadName(threadId)` and **before** incrementing `closingThreads` or destroying `uploadRequests` (`machine/service.js:1763-1764`), call `await this.commands.beginArchive(threadId)` (removing the separate `closingThreads.set` increment at line 1763, while keeping the `finally` decrement). If `beginArchive` throws 409, nothing is mutated (`closingThreads`, `uploadRequests`, `archivingThreads`, `archivedThreads`, sessions, and worktrees stay untouched).

### S4. Hub archive guard, Needs you, chat view, and handoff (`viewer/app/threads.js`, `viewer/app/views.js`, `viewer/app/chat.js`, `viewer/app/handoff.js`)

- Hub `archive(hub, id, by)` (`viewer/app/threads.js`):
  - Place the command guard right after the special/handoff/package refusal checks (`viewer/app/threads.js:267-272`) and **before** mutating `thread.package.stopped_at`, closing open asides, cancelling aside turns, saving, or calling `hub.call(thread.machine, '/v1/archive', ...)`:
    - Scan non-replaced `command` cards on `thread.cards`:
      - If any has `state === 'running'`: throw 409 `A command is still running. Wait for it to finish before archiving.`
      - If any has `state === 'starting'` and `typeof card.starting_at === 'number'` and `Date.now() - card.starting_at < (hub.commandStartingCutoffMs ?? COMMAND_STARTING_CUTOFF_MS)`: throw 409 `A command may still be starting. Wait for it to finish or confirm its state before archiving.`
  - A refused archive leaves the thread completely unchanged (asides stay open, package `stopped_at` untouched).
  - If the hub check passes (including on an older machine without `/v1/archive`'s guard, where 11 minutes have already elapsed past the 10-minute command limit) and `hub.call(thread.machine, '/v1/archive', ...)` returns 409, it propagates and the thread remains unarchived.
  - Once `hub.call(thread.machine, '/v1/archive', ...)` succeeds (right before saving `thread.archived = true`), settle any remaining non-replaced `command` card with `state === 'starting'` locally to `declined` (no lead message), so archived threads do not display "Couldn't confirm it started" forever.
  - Project disconnect (`viewer/app/routes.js` `removeProject`) calls `hub.archive(thread.id)` and already catches and reports per-thread archive errors, so blocked threads stay unarchived and are reported in its summary.
- `addNeeds` (`viewer/app/views.js`): count `command` cards where `(card.state === 'waiting' || card.state === 'starting') && !card.answered && !card.replaced && !card.retracted_at`, titled `Run a command?`.
- Chat view (`viewer/app/chat.js`): when mapping `thread.cards` for `GET /chat`, decorate each non-replaced `command` card with `state === 'starting'` with `starting_fresh: typeof card.starting_at === 'number' && (hub.now ? hub.now() : Date.now()) - card.starting_at < 10_000`. Computing this on the hub avoids phone-vs-hub clock skew and automatically flips `data.cards` (and `chatSig`) on the next poll after 10 s so the browser redraws.
- Handoff (`viewer/app/handoff.js`): `quietReason` refuses export while any `command` card has `['waiting', 'starting', 'running'].includes(card.state)` (`A command is waiting`). Exported history already formats `card.state`, which handles `starting` automatically.

### S5. Thread page (`viewer/pages/thread.js`, `viewer/pages/thread.css`)

- Polling refresh (`poll(force = false)`): track the active poll promise; when `force` is true and a poll is already in flight, await the in-flight poll and then run a fresh `/chat` fetch so a stale poll cannot mask a just-persisted card state.
- In-flight presses:
  - Pressing **Run** from `waiting` shows **Starting…** on the active button; pressing **Try again** from `starting` shows **Checking…**; pressing **Decline** shows **Declining…**; all buttons on the card are disabled while in flight.
  - After a failed `run` or `decline` press on a `command` card, keep `cardErrors[card.id]` and `await poll(true)` **before** clearing `commandSending[card.id]`, so controls stay disabled until the fresh `/chat` read renders the persisted `starting` state (never flashing stale waiting buttons even if a background poll was in flight).
- For a non-withdrawn `command` card with `state === 'starting'` (after a failed press, on reload, or on another device):
  - Keep the warn-coloured card header (**Run a command**).
  - Status line: if `!cardErrors[card.id]` and `card.starting_fresh` is true, show **Starting…** (so a normal healthy in-flight Run on another device does not flash failure copy, and once the hub's 10 s window passes, the next poll flips `starting_fresh` to `false` and redraws); otherwise show **Couldn't confirm it started**.
  - Show three buttons (disabled on an archived thread or while a press is in flight):
    - **Try again** (primary) — sends `{ action: 'run' }` directly without a second confirmation tap (Collin already confirmed running this command).
    - **Decline** (danger) — sends `{ action: 'decline' }`.
    - **Talk about it** — sends `{ action: 'talk' }`.
  - Any error from **Try again**, **Decline**, or **Talk about it** renders in `.card-error` above the buttons.

### S6. Protocol and user guide (`protocol/app/cards-lead.md`, `protocol/app/lead.md`, `docs/guide/`)

- `protocol/app/cards-lead.md` (`### \`command\``):
  - List `starting` among the card states (`waiting`, `starting`, `running`, `ran`, `declined`, `failed`).
  - Explain that a lost start reply leaves the card in `starting` (not retractable; Collin can retry, decline safely via the machine or after 11 minutes, or talk), that definitive start refusals fail the card, and that archive waits while a command is running or freshly starting.
- `protocol/app/lead.md` (`## Archiving`):
  - Note that archiving is refused while a `command` card is running or freshly starting.
- `docs/guide/sudo.md`:
  - Rewrite line 15 ("the card says so and stays waiting so you can try again") and document the `starting` state, **Try again**, **Decline** (including that offline decline after 11 minutes is final and ignores any late result if the machine reconnects), and **Talk about it**.
- `docs/guide/threads.md`:
  - Document that archive is refused while a command is running or might be starting.
- `docs/guide/README.md`:
  - Check and update the guide index entries if any entry wording changes (`CONTRIBUTING.md:43`).
- Update every shifted `Source:` reference across `docs/guide/` (`grep -rn 'Source:' docs/guide` for each edited file).

### Non-goals

- Stopping or cancelling a running command from the card, live output streaming, waiting-card expiry, or changing the withdrawn-vs-waiting check order in `viewer/app/threads.js` (handled in `4a43351700e5`).
- Changes to `sudo` cards or `sudo-helper/`.
- Interactive commands or editing the command text on the card.

### Validation

Write tests covering S1–S5 and run:

- `node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js`:
  - `starting` persisted before machine call; retract refused while `starting` (`the command is already starting`).
  - Lost/timeout/5xx/invalid-body/non-JSON (exercised through real `MachineClient`) `run` leaves `starting`, refreshes `starting_at` on retry, and returns 502.
  - First-dispatch 4xx (`400`, `401`, `403`, `404`, `422`) moves `starting` → `failed` and notifies lead once; retry `400`/`409`/`422` moves `starting` → `failed`, while retry `401`/`403`/`404` leaves `starting` with 502.
  - `talk` allowed from `starting`.
  - `decline` from `starting`: machine returns `declined` → declined + lead message; machine returns `running`/`ran`/`failed` → card adopts that real state; machine unreachable/404 before cutoff → 502 naming remaining minutes + stays `starting`; machine unreachable/404 at or after cutoff (`commandStartingCutoffMs`) → local `declined` + lead message, and a later outcome callback is ignored (200 no-op).
  - `POST /api/machine/command-outcome` applies `running`/`ran`/`failed` to a `starting` card.
  - Hub archive refused (409) when a command is `running` or `starting` within cutoff (measured from latest `starting_at` after a retry), leaving open asides and package `stopped_at` untouched; allowed after cutoff (still propagating machine 409 if machine says running), settling stale `starting` cards locally to `declined` without a lead message once archive succeeds; project disconnect reports blocked archive cleanly.
  - `addNeeds` includes `starting`; `GET /chat` sets `starting_fresh` true under 10 s and false at/after 10 s; handoff `quietReason` blocks `starting`.
- `bash machine/test/run.sh machine/test/commands.test.js`:
  - `POST /v1/commands/decline` on unseen id records `declined` and blocks a later `POST /v1/commands/start` (returns `declined`, spawns nothing).
  - `POST /v1/commands/decline` on a running or finished id returns that existing state without overwriting it; missing `id`/`thread_id` returns 400.
  - `archive` returns 409 while a command for that thread is running (leaving uploads/markers untouched) and succeeds once it finishes without writing `command-requests.json`; when `archive` wins and retains a checkout, a subsequent `start` returns 409 `thread is archived`.
- `npm --prefix viewer run test:browser -- app-command-card.spec.js`:
  - Against a real persisted hub `starting` state (failing machine behind the hub, not intercepting the browser press before the hub), including with a stale `/chat` poll held across the failed press: controls stay disabled through a fresh `/chat` read, then render `starting` with "Couldn't confirm it started", the error, and **Try again**, **Decline**, and **Talk about it** (no flash of waiting buttons).
  - Reloading the page keeps the `starting` view and buttons; **Try again** sends `run` without a second confirmation tap; **Decline** works from `starting`.
  - A fresh `starting` card (`starting_fresh: true`, no error) renders "Starting…" and redraws to "Couldn't confirm it started" once `starting_fresh` flips to `false` on a later poll.
  - Phone width (390 px) stays free of horizontal scroll (`app-command-card.spec.js` is already in `viewer/test/firefox-specs.js`).
- Protocol and guide check: read the updated `protocol/app/cards-lead.md`, `protocol/app/lead.md`, `docs/guide/sudo.md`, `docs/guide/threads.md`, and `docs/guide/README.md`, and verify every shifted `Source:` reference in `docs/guide/`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A delayed `start` request could execute after `decline` if 500 newer commands complete and evict the decline record from `finished` | Needs one delayed HTTP request to sit in flight while 500 user-approved commands finish on the same machine (rare path, `realism.md`) | review-round-1 |
| A `start` TCP packet delayed > 11 minutes after the hub's 10 s socket timeout, or a machine configured with custom test-override env vars (`WHEELCHAIR_COMMAND_TIMEOUT_MS` / `WHEELCHAIR_COMMAND_KILL_GRACE_MS`) above 10 min, could outlive the 11-minute cutoff | Needs >11 min network packet delay after client socket destruction or non-default test-only env vars exceeding the 10-minute contract (rare path, `realism.md`) | review-round-1 |
| An offline local decline after 11 minutes discards a late command outcome if the command actually ran while the machine was unreachable | Intentional consequence of Decision 5 + `IDEA.md`'s one-message-per-card constraint: declining offline closes the card as declined so Collin can move on, documented in the user guide | review-round-1 |
| Pre-upgrade `waiting` cards that already lost a Run reply within the 10 minutes before the hub restarts on this version can still be declined locally | One-time upgrade-boundary edge case (rare path, `realism.md`); calling the machine on every untouched `waiting` decline would break offline decline | review-round-1 |
| A `start` request queued behind stalled local filesystem I/O in `commands.change` for > 11 continuous minutes could spawn after an offline local decline | Requires local `fs.stat`/`atomicWrite` on the machine to stall for > 11 minutes without crashing and then resume (rare path, `realism.md`); adding cross-host wall-clock deadlines would introduce clock-skew refusals | review-round-2 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Lanes:** intent lens (claude / claude-opus-5-5); mechanics lens (gpt / gpt-6.2-sol); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Hub archive check placed after `stopped_at` and closing asides; wrong method name (`hub.client.archive` vs `hub.call`) | upheld | S4 moves guard before any state mutation (`threads.js:273`) and names `hub.call(thread.machine, '/v1/archive', ...)` |
| intent | minor | Normal healthy Run shows "Couldn't confirm it started" for up to 10 s on reload/other device; in-flight button says Checking… | upheld | S5 keeps Starting… on Run press and shows "Starting…" for `< 10 s` with no error on persisted `starting` cards |
| intent | minor | Decline error says "wait until 11 minutes after the last Run attempt" without showing how long is left | upheld | S2 computes and displays remaining minutes (`about N min`) |
| intent | minor | S6 misses rewriting `docs/guide/sudo.md:15` and updating `docs/guide/README.md` | upheld | S6 explicitly names both |
| intent | minor | Check once built: `/v1/commands/start` waiting behind `withThreadLock` could hit 10 s timeout | upheld | S3 removes `withThreadLock` from `start`, using `commands.change` + `closingThreads`/`archivingThreads`/`archivedThreads` instead (Decision 7) |
| mechanics | blocking | 11-min cutoff unsafe when `start` queues behind `withThreadLock`, with custom env timeouts, or on older machine without archive guard | upheld | S3 removes `withThreadLock` queueing; S2/S4 document 10 min + 10 s + 2 s < 11 min and hub guard on older machines; >11 min delayed packet / custom env > 10 min logged in Accepted Risks |
| mechanics | blocking | Rare path: delayed Start after 500 newer results evict decline record from `finished` | accepted-risk | Rare path (`realism.md`): requires 500 commands completing while one HTTP start sits in flight; Accepted Risks |
| mechanics | major | 4xx on Try again (e.g. 401 after secret rotation) only resolves the retry, not an earlier lost dispatch | upheld | S2 restricts retry definitive refusals to `400`, `404`, `409`, `422`; `401`/`403` on retry stay `starting` (Decision 8) |
| mechanics | major | Offline Decline after cutoff discards completed command's exit code/output on reconnect | upheld | S2/S6 make offline local decline explicitly final under Decision 5 + `IDEA.md` one-message constraint; documented in guide and Accepted Risks |
| mechanics | major | Queued Start can spawn after Archive wins and retains checkout | upheld | S3 checks `closingThreads`/`archivingThreads`/`archivedThreads` inside `commands.change`, returning 409 `thread is archived`; test added |
| mechanics | major | Rollout: pre-upgrade `waiting` cards from lost Run replies stay on old path | accepted-risk | Rare path (`realism.md`): one-time upgrade-boundary race within 10 min before restart; Accepted Risks |
| mechanics | minor | `MachineClient` strict parser discards HTTP status on non-JSON responses other than 404 | upheld | S2 documents non-JSON error handling as ambiguous 502 and adds a real `MachineClient` test |
| mechanics | minor | Hub archive closes asides before guard; machine archive destroys uploads before lock | upheld | S4 moves hub guard before first mutation; S3 runs `commands.beginArchive` before `closingThreads`/`uploadRequests.destroy()` |
| mechanics | minor | Browser doesn't refresh after 502; existing test intercepts press before hub | upheld | S5 triggers `refresh()` on 502 while keeping error; browser test uses real persisted hub state |
| mechanics | minor | S6 omits `docs/guide/README.md` and `protocol/app/lead.md` Archiving section | upheld | S6 includes both |
| mechanics | minor | Validation bullet (`pick-tests.js`) imports whole suites into Spec | upheld | Removed from Validation; targeted commands only |

### Round 2 — 2026-12-01

**Lanes:** intent lens (claude / claude-opus-5-5); mechanics lens (gpt / gpt-6.2-sol); cross-family: yes.

**Changed since Round 1:**
- S2: split first-dispatch vs retry 4xx handling (retry only fails on `400`, `404`, `409`, `422`; `401`/`403` stay `starting`); documented non-JSON strict-parser behavior; decline error names remaining minutes; offline local decline documented as final.
- S3: removed `withThreadLock` from `POST /v1/commands/start`; added atomic `commands.beginArchive(threadId)` before `closingThreads`/`uploadRequests.destroy()`; `commands.start` refuses `closingThreads`/`archivingThreads`/`archivedThreads` (409) even when a checkout is retained.
- S4: moved hub archive guard before `stopped_at` and aside mutations; named `hub.call(thread.machine, '/v1/archive', ...)`.
- S5: kept "Starting…" during in-flight Run and for persisted `starting` cards `< 10 s` old with no error; immediate `refresh()` on 502.
- S6: added `docs/guide/sudo.md:15` rewrite, `docs/guide/README.md`, and `protocol/app/lead.md` Archiving section.
- Validation: removed `pick-tests.js` whole-suite bullet; added real `MachineClient` non-JSON test, retained-checkout archive test, and hub-backed browser test.
- Accepted Risks: recorded 4 accepted risks from Round 1.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | S3/Decision 7 describe keeping `POST /v1/commands/start` outside `withThreadLock` as removing a lock that isn't there (`machine/service.js:2899-2901`) | upheld | S3 and Decision 7 clarified to state existing lock-free handler is kept |
| intent | minor | Archiving past the 11-min cutoff leaves stale `starting` cards showing "Couldn't confirm it started" forever on the archived thread | upheld | S4 settles stale `starting` cards locally to `declined` (no lead message) once machine archive succeeds |
| intent | minor | S5 compares browser `Date.now()` to hub `card.starting_at`, vulnerable to phone clock skew | upheld | S4/S5 compute `starting_fresh` on the hub in `viewer/app/chat.js` |
| mechanics | blocking | Rare path: Start queued in `commands.change` during > 11 min stalled checkout I/O could spawn after offline Decline | accepted-risk | Rare path (`realism.md`): requires >11 min continuous local `fs.stat`/`atomicWrite` stall then recovery; Accepted Risks |
| mechanics | major | Rare path: retry 404 (including non-JSON 404 from a misrouted service) fails card as definitive refusal | downgraded (minor) | Rare path (`realism.md`) in normal use, and `commands.start` never returns 404 (`machine/lib/commands.js:66-75`); narrowed S2 retry definitive refusals to `400`, `409`, `422` |
| mechanics | major | Rare path: `beginArchive` inside `change` writes `command-requests.json` and could reject after incrementing `closingThreads` | downgraded (minor) | Rare path (`realism.md`) in normal use, and `beginArchive` mutates neither `entries` nor `finished` (`machine/lib/commands.js:38-47`); S3 serializes `beginArchive` on `this.lock` without writing disk |
| mechanics | minor | S5 `poll()` returns early when `busy`, so an in-flight stale poll could re-enable waiting controls; `post()` drops HTTP status | upheld | S5 adds `poll(force = false)` awaiting in-flight poll and fetching fresh `/chat` before clearing `commandSending[card.id]` on error; browser test added |
| mechanics | minor | S5 `chatSig` doesn't change when a fresh `starting` card crosses 10 s, so "Starting…" may never redraw | upheld | Solved with `starting_fresh` in `viewer/app/chat.js`: flipping `true` → `false` changes `data.cards` and `chatSig`; browser test checks both states |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Machine decline endpoint and atomic start/archive gate (S3) | `machine/lib/commands.js`, `machine/service.js`, `machine/test/commands.test.js` | standard / gpt-6.1-terra | `wc-439ce28d7757-worker` | `bash machine/test/run.sh machine/test/commands.test.js` | done |
| T2 | Hub command state machine, machine client, press/archive guards, views, chat, handoff (S1, S2, S4) | `viewer/app/cards.js`, `viewer/app/machine-client.js`, `viewer/app/threads.js`, `viewer/app/views.js`, `viewer/app/chat.js`, `viewer/app/handoff.js`, `viewer/test/app-command-card.test.js` | standard / gpt-6.1-terra | `wc-439ce28d7757-worker-2` | `node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js` | done |
| T3 | Thread page UI and browser tests (S5) | `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/test/app-command-card.spec.js` | standard / gpt-6.1-terra | `wc-439ce28d7757-worker-3` | `npm --prefix viewer run test:browser -- app-command-card.spec.js` | done |
| T4 | Protocol docs, user guide, and Source: reference remap (S6) | `protocol/app/cards-lead.md`, `protocol/app/lead.md`, `docs/guide/` | standard / gpt-6.1-terra | `wc-439ce28d7757-worker-4` | Read updated docs and verify `Source:` references | done |

## Log

- 2026-12-01 — Created PLAN.md after IDEA.md confirmation and MAP.md completion. Peer lead `wc-4a43351700e5-lead` (`Make the Run a command card solid`) reached out during ideation about overlapping Run a command card files; added as the first Open Question.
- 2026-12-01 — All Open Questions settled (Decisions 4–6). Look (b) via `session leads` found no new overlaps. Spec written and status set to `ready-for-review`.
- 2026-12-01 — Round 1 triaged (14 counted findings resolved, 2 rare paths recorded in Accepted Risks). Spec updated for Round 2.
- 2026-12-01 — Round 2 clean (0 upheld blocking/major; 7 counted minor/downgraded findings resolved, 1 rare path recorded in Accepted Risks). Added Spec Mermaid diagrams and set status to `approved`.
- 2026-12-01 — Choice: T1, `machine/test/commands.test.js`: used a non-Git checkout retained after `git status` fails to exercise a completed archive with a retained checkout (a rebase keeps the archive open in the existing service).
- 2026-12-01 — T1 accepted (band: scout): merged `wc-439ce28d7757-w1`; all 27 tests in `machine/test/commands.test.js` pass.
- 2026-12-01 — Choice: T2, `viewer/app/cards.js`: expose `changed` in the `commandOutcome` response (matching `sudoOutcome`) so late-outcome no-ops are observable.
- 2026-12-01 — T2 accepted (band: bigger-scout): merged `wc-439ce28d7757-w2`; all 85 tests in `viewer/test/app-command-card.test.js` and `viewer/test/protocol-rules.test.js` pass. Dispatched T3 (`wc-439ce28d7757-worker-3`).
- 2026-12-01 — Choice: T3, `viewer/test/app-command-card.spec.js`: used a local HTTP machine double returning 503 for start and a confirmed decline, leaving the real hub and browser press path intact.
- 2026-12-01 — T3 accepted (band: scout): posted screenshot image card, merged `wc-439ce28d7757-w3`, removed an accidental 9-line `state === 'starting'` branch from `case 'sudo':` (`ff52a2133`) flagged by scout, and re-verified 26/26 Playwright tests pass in Chromium and Firefox. Dispatched T4 (`wc-439ce28d7757-worker-4`).
- 2026-12-01 — Choice: T4, `docs/guide/handoffs.md`: included `starting` in the existing export wait list to match `viewer/app/handoff.js:134`.
- 2026-12-01 — T4 accepted (band: scout): merged `wc-439ce28d7757-w4`; `viewer/test/protocol-rules.test.js` (56/56) passes and all 668 `Source:` citations across `docs/guide/*.md` are valid with zero missed shifts.

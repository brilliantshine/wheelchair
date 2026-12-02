---
slug: command-run-safety
status: ready-for-review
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

## Spec

### Summary

Adds two safety mechanisms to the `command` (**Run a command**) card:

1. **Unconfirmed-start (`starting`) state:** Pressing **Run** persists `state: 'starting'` and `starting_at` before calling the machine. If the reply is lost (transport error, timeout, 5xx, or invalid body), the card stays `starting` across reloads so neither Collin nor the lead can silently decline a running command. Definitive 4xx machine refusals on start move `starting` to `failed`. From `starting`, Collin sees "Couldn't confirm it started" with **Try again**, **Decline** (which asks the machine to confirm-and-block first, or falls back to local decline 11 minutes after the latest dispatch), and **Talk about it**.
2. **Archive guard:** Archiving a thread is refused on the hub while any `command` card is `running`, or `starting` within 11 minutes of its latest dispatch (`starting_at`). The machine's archive endpoint also checks its own command store under the thread lock and refuses to remove the checkout while any command for that thread is running.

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

- Constant `COMMAND_STARTING_CUTOFF_MS = 11 * 60 * 1000` (overridable on `hub.commandStartingCutoffMs` for tests).
- `MachineClient` (`viewer/app/machine-client.js`):
  - `commandStart(machineName, body)`: on non-200 HTTP response, attach both `error.machineAnswer = true` and `error.status = result.status` (in addition to `error.message`).
  - Add `commandDecline(machineName, body)`: calls `passThrough(machineName, '/v1/commands/decline', 'POST', body, limit)` with the same `commandStartTimeout` (default 10 s) and timeout race; on non-200 attaches `error.machineAnswer = true` and `error.status = result.status` and throws.
- `pressCommand` (`viewer/app/threads.js`):
  - Allowed states: `waiting` and `starting` (else 409 `this command is no longer waiting`).
  - `talk`: allowed from both `waiting` and `starting`; queues `[card <id>] talk about: command request` to the latest live lead (409 `no live lead` if none), changes nothing on the card.
  - `run` (from `waiting` or `starting`):
    1. Set `card.state = 'starting'` and `card.starting_at = Date.now()`, and save the thread (`await hub.save(thread)`) **before** calling `hub.client.commandStart`. Every retry from `starting` refreshes `card.starting_at = Date.now()` and saves before dispatching.
    2. Call `hub.client.commandStart(thread.machine, { id: card.id, thread_id: thread.id, command: card.command, cwd: thread.worktree })`.
    3. On 200 with a valid status (`validCommandStatus(status, { allowDeclined: true })`): apply via `applyCommandState` and return `{ queued: false, state: card.state }`.
    4. On HTTP 4xx from the machine (`error.machineAnswer && error.status >= 400 && error.status < 500`): the machine definitively did not start the command. Apply `{ state: 'failed', reason: error.message || \`machine refused start (HTTP ${error.status})\` }` via `applyCommandState` and return `{ queued: false, state: card.state }`.
    5. On any other failure (transport error, timeout, HTTP 5xx, or invalid 200 body): leave the card in `starting` and throw 502 ``Couldn't confirm it started on ${thread.machine}: ${detail}. Try again.`` (where `detail` is `error.machineAnswer ? error.message : 'no answer'`).
  - `decline`:
    - From `waiting`: apply `{ state: 'declined' }` locally with no machine call (unchanged).
    - From `starting`:
      1. Call `hub.client.commandDecline(thread.machine, { id: card.id, thread_id: thread.id })`.
      2. On 200 with a valid status (`validCommandStatus(status, { allowDeclined: true })`): apply via `applyCommandState` and return `{ queued: false, state: card.state }`. (If the command already started or finished, this updates the card to `running`, `ran`, or `failed` instead of declining.)
      3. On any failure (transport error, timeout, invalid body, 5xx, or 4xx such as 404 on an older machine without `/v1/commands/decline`):
         - Check cutoff: `const cutoff = hub.commandStartingCutoffMs ?? COMMAND_STARTING_CUTOFF_MS`.
         - If `Date.now() - (card.starting_at || 0) >= cutoff`: apply `{ state: 'declined' }` locally via `applyCommandState` and return `{ queued: false, state: card.state }`.
         - Otherwise leave the card in `starting` and throw 502 ``Couldn't confirm with ${thread.machine} whether it started (${detail}). Try again, or wait until 11 minutes after the last Run attempt to decline locally.``

### S3. Machine decline endpoint and start/archive locking (`machine/lib/commands.js`, `machine/service.js`)

- `CommandRequests` (`machine/lib/commands.js`):
  - Add `decline(input)`: serialized via `this.change(async (entries, finished) => ...)`:
    - Validate `input?.id` and `input?.thread_id` are non-empty strings (else throw 400 `invalid command decline request`).
    - If `Object.hasOwn(entries, id)`: return `resultOf(entries[id])` without modifying it.
    - If `finished.find(item => item.id === id)` exists: return that remembered result (without `id`).
    - Otherwise append `{ id, state: 'declined' }` to `finished` (trimming to the last 500 entries, persisted atomically) and return `{ state: 'declined' }`.
    - Because `start(input)` already checks `finished` before reserving or validating `cwd`, a subsequent or delayed `start(input)` for a declined id returns `{ state: 'declined' }` and spawns nothing.
  - Add `hasRunningForThread(threadId)`: serialized via `this.lock` (so it waits for any in-flight `start` reservation to finish), returning `true` if any entry in `this.entries` has `entry.thread_id === threadId && entry.state === 'running'`, else `false`.
- `machine/service.js`:
  - Add hub-authenticated endpoint `POST /v1/commands/decline` calling `this.commands.decline(body)`.
  - Run `POST /v1/commands/start` inside `this.withThreadLock(body.thread_id, ...)` when `typeof body?.thread_id === 'string' && body.thread_id.length > 0` (so `start` and `archive` for the same thread cannot interleave; `start` only holds the lock through reservation/spawn, never for the command's duration). Validate missing `thread_id` as 400 before or inside `commands.start`.
  - In `archive(body)` inside `this.withThreadLock(threadId, ...)`, before stopping sessions or touching worktrees, check `if (await this.commands.hasRunningForThread(threadId))` and throw a 409 error `a command is still running in this thread`.

### S4. Hub archive guard, Needs you, and handoff (`viewer/app/threads.js`, `viewer/app/views.js`, `viewer/app/handoff.js`)

- Hub `archive(hub, id)` (`viewer/app/threads.js`), before calling `hub.client.archive`:
  - Scan non-replaced `command` cards on `thread.cards`:
    - If any has `state === 'running'`: throw 409 `A command is still running. Wait for it to finish before archiving.`
    - If any has `state === 'starting'` and `typeof card.starting_at === 'number'` and `Date.now() - card.starting_at < (hub.commandStartingCutoffMs ?? COMMAND_STARTING_CUTOFF_MS)`: throw 409 `A command may still be starting. Wait for it to finish or confirm its state before archiving.`
  - If the hub check passes and the machine's `/v1/archive` returns 409 (for example, a command is still running on the machine past the 11-minute starting window), `hub.client.archive` propagates the 409 error and the thread remains unarchived.
  - Project disconnect (`viewer/app/routes.js` `removeProject`) calls `hub.archive(thread.id)` and already catches and reports per-thread archive errors, so blocked threads stay unarchived and are reported in its summary.
- `addNeeds` (`viewer/app/views.js`): count `command` cards where `(card.state === 'waiting' || card.state === 'starting') && !card.answered && !card.replaced && !card.retracted_at`, titled `Run a command?`.
- Handoff (`viewer/app/handoff.js`): `quietReason` refuses export while any `command` card has `['waiting', 'starting', 'running'].includes(card.state)` (`A command is waiting`). Exported history already formats `card.state`, which handles `starting` automatically.

### S5. Thread page (`viewer/pages/thread.js`, `viewer/pages/thread.css`)

- For a non-withdrawn `command` card with `state === 'starting'`:
  - Keep the warn-coloured card header (**Run a command**).
  - Show a status line: **Couldn't confirm it started** (never "Starting…", which is reserved for an active in-flight request).
  - Show three buttons (disabled on an archived thread):
    - **Try again** (primary) — sends `{ action: 'run' }` directly without a second confirmation tap (Collin already confirmed running this command). While in flight, label reads **Checking…** and all buttons on the card are disabled.
    - **Decline** (danger) — sends `{ action: 'decline' }`. While in flight, label reads **Declining…** and all buttons on the card are disabled.
    - **Talk about it** — sends `{ action: 'talk' }`. While in flight, all buttons are disabled.
  - Any 502 error from **Try again**, **Decline**, or **Talk about it** renders in `.card-error` above the buttons.
  - Reloading the page renders this same `starting` view from the persisted card state.

### S6. Protocol and user guide (`protocol/app/cards-lead.md`, `docs/guide/`)

- `protocol/app/cards-lead.md` (`### \`command\``):
  - List `starting` among the card states (`waiting`, `starting`, `running`, `ran`, `declined`, `failed`).
  - Explain that a lost start reply leaves the card in `starting` (not retractable; Collin can retry, decline safely via the machine or after 11 minutes, or talk), that definitive 4xx start refusals fail the card, and that archive waits while a command is running or freshly starting.
- `docs/guide/sudo.md` and `docs/guide/threads.md`:
  - Document the unconfirmed-start recovery controls (**Try again**, **Decline**, **Talk about it**, 11-minute offline fallback) and that archiving waits while a command is running or might be starting.
  - Update any `Source:` line references across `docs/guide/` shifted by this change (`grep -rn 'Source:' docs/guide` for each edited file).

### Non-goals

- Stopping or cancelling a running command from the card, live output streaming, waiting-card expiry, or changing the withdrawn-vs-waiting check order in `viewer/app/threads.js` (handled in `4a43351700e5`).
- Changes to `sudo` cards or `sudo-helper/`.
- Interactive commands or editing the command text on the card.

### Validation

Write tests covering S1–S5 and run:

- `node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js`:
  - `starting` persisted before machine call; retract refused while `starting` (`the command is already starting`).
  - Lost/timeout/5xx/invalid-body `run` leaves `starting`, refreshes `starting_at` on retry, and returns 502.
  - Definitive 4xx (`400`, `401`, `403`, `404`, `422`) on `run` moves `starting` → `failed` and notifies lead once.
  - `talk` allowed from `starting`.
  - `decline` from `starting`: machine returns `declined` → declined + lead message; machine returns `running`/`ran`/`failed` → card adopts that real state instead of declining; machine unreachable/404 before 11 min → 502 + stays `starting`; machine unreachable/404 at or after 11 min (using `commandStartingCutoffMs`) → local `declined` + lead message.
  - `POST /api/machine/command-outcome` applies `running`/`ran`/`failed` to a `starting` card.
  - Hub archive refused (409) when a command is `running` or `starting` within cutoff (measured from latest `starting_at` after a retry), allowed after cutoff (still propagating machine 409 if machine says running), and project disconnect reports blocked archive cleanly.
  - `addNeeds` includes `starting`; handoff `quietReason` blocks `starting`.
- `bash machine/test/run.sh machine/test/commands.test.js`:
  - `POST /v1/commands/decline` on unseen id records `declined` and blocks a later `POST /v1/commands/start` (returns `declined`, spawns nothing).
  - `POST /v1/commands/decline` on a running or finished id returns that existing state without overwriting it.
  - `POST /v1/commands/decline` validates missing `id`/`thread_id` (400).
  - `archive` returns 409 while a command for that thread is running (and succeeds once it finishes); `start` and `archive` serialize under the thread lock.
- `npm --prefix viewer run test:browser -- app-command-card.spec.js`:
  - After a 502 on Run, card shows "Couldn't confirm it started" with **Try again**, **Decline**, and **Talk about it** (plus the error).
  - Reloading the page keeps the `starting` view and buttons; **Try again** sends `run` without a second confirmation tap; **Decline** works from `starting`.
  - Phone width (390 px) stays free of horizontal scroll (`app-command-card.spec.js` is already in `viewer/test/firefox-specs.js`).
- Protocol and guide check: read the updated `protocol/app/cards-lead.md`, `docs/guide/sudo.md`, and `docs/guide/threads.md`, and verify every shifted `Source:` reference in `docs/guide/`.
- `node test-support/pick-tests.js --base <comparison commit>` and the commands it prints.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-01 — Created PLAN.md after IDEA.md confirmation and MAP.md completion. Peer lead `wc-4a43351700e5-lead` (`Make the Run a command card solid`) reached out during ideation about overlapping Run a command card files; added as the first Open Question.
- 2026-12-01 — All Open Questions settled (Decisions 4–6). Look (b) via `session leads` found no new overlaps. Spec written and status set to `ready-for-review`.

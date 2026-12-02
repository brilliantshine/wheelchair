---
slug: command-card-solid
status: ready-for-review
created: 2026-12-01
---

# Make the Run a command card solid

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip designer mockups for this feature | The visible changes (Stop button and live output in running state, Cancelled and Expired outcomes) reuse existing command/sudo card components and CSS classes (`actions`, `danger` button, `sudo-outcome`, `sudo-output`, `sudo-cut`) with no new layout or design language. | defaulted |
| 2 | Overlap with 439ce28d7757: Keep the plan as it is (stop button, live output, waiting expiry, and withdrawn-press ordering); thread 439ce28d7757 was working on dropped Run replies and archiving during a command, not these four items (overlap card d65feedd-5f84-429f-9524-39426233d98b) | Collin chose to keep both threads moving in parallel since their features are distinct and only share underlying files. | user |
| 3 | Tapping Stop cancels a running command immediately (one tap, no confirmation) | Faster and safer when a command is stuck or misbehaving. | user |
| 4 | Default waiting command card expiry to 1 hour | Matches sudo cards so both command-running cards follow the same rule by default. | user |
| 5 | Add a Settings → Threads control for command card expiration time | Collin requested a setting to control the expiration time; updated `IDEA.md` to include it. | idea-change |
| 6 | Use preset dropdown values (`15m`, `30m`, `1h`, `4h`, `24h`, `Never`) in Settings → Threads (`command_expiry_minutes`, default `60`), evaluated dynamically against `card.created_at`; deliver live output on the machine's existing 2s poll tick bounded to the 64 KiB head+tail cap; Stop sends SIGTERM then SIGKILL after the existing kill grace period | Phone-friendly presets match existing Settings controls, dynamic evaluation works cleanly on existing waiting cards without migration, and reusing the 2s poll tick and 64 KiB buffer keeps the machine and hub simple and bounded. | defaulted |

## Spec

### Overview

This feature hardens the lead-only **Run a command** card (`kind: "command"`) in four areas plus a Settings control:

1. **Stop a running command** from the card (one tap, process-group SIGTERM → grace → SIGKILL, `cancelled` state and lead notification).
2. **Live output while running** (machine pushes bounded partial output to the hub on its poll tick; hub persists it on the running card; browser renders it live).
3. **Waiting command card expiry & setting** (hub-side expiry after `command_expiry_minutes`, default 60 minutes, configurable in Settings → Threads; `expired` state, cleared from Needs you, lead notified).
4. **Withdrawn command card press ordering** (archived, assistant, and state checks run before the generic withdrawn check for `command` cards).
5. **Protocol, API docs, and user guide updates** matching all visible behavior changes.

**Non-goals (explicitly out of scope):**
- Dropped connections when pressing Run (`starting` in-between state) and archiving a thread while a command runs (handled by thread `439ce28d7757`).
- Interactive stdin, commands longer than 10 minutes, or background processes outliving the command.
- Changes to `sudo` cards.

---

### S1. Machine runner: cancel running command & live output (`machine/lib/commands.js`, `machine/service.js`)

#### S1.1 In-memory active command tracking & output snapshots
- `CommandRequests` (`machine/lib/commands.js`) tracks active running commands in memory (e.g., `this.active = new Map()` keyed by `cardId`) holding:
  - `child` (once spawned), `pgid` (once spawned),
  - `snapshot()`: returns `{ output: Buffer.concat([first, last]).toString('utf8'), truncated: total > first.length + last.length, bytes: total }` using the existing 32 KiB head + 32 KiB tail buffers (`first`, `last`, `total`),
  - `lastSentBytes` (initially `0`),
  - `cancelRequested` (boolean, initially `false`), `killTimer` (optional timeout handle for SIGKILL after `this.grace`), `triggerCancel()` callback.
- Keep `this.active` in memory only; do not write live output chunks to `<stateDir>/command-requests.json` on every tick.

#### S1.2 `cancel(id)` method and `POST /v1/commands/cancel`
- Add `POST /v1/commands/cancel` in `machine/service.js`, authorized with `await this.authorize(request, 'hub')` (same hub-only secret check as `/v1/commands/start`).
- Request body: `{ id }` where `id` is a non-empty string; otherwise return HTTP `400` (`'invalid command cancel'`).
- `CommandRequests.cancel(id)` runs under `change()` (or synchronizes with `this.lock`):
  - If `Object.hasOwn(this.entries, id)`:
    - If `this.entries[id].state !== 'running'`, return `resultOf(this.entries[id])` (idempotent: already terminal, e.g., `ran`, `failed`, or `cancelled`).
    - Otherwise (`state === 'running'`):
      - Set `cancelRequested = true` on the active record (creating/marking a pending cancel flag even if `spawn()` has not yet populated `child.pid`).
      - If `pgid` is already known and cancel has not yet signaled the group: send `SIGTERM` to `-pgid` (`signalGroup(pgid, 'SIGTERM')`), record `killAt = Date.now() + this.grace`, and schedule `SIGKILL` after `this.grace` (unref'd timer, cleared on `finalize`).
      - Return `{ state: 'running', cancelling: true }`.
  - Else if `id` is in `this.finished`:
    - Return the remembered summary (`{ state, exit_code?, reason? }` without `id`, matching `start()` dedupe).
  - Else:
    - Throw `404` (`'unknown command'`).
- Race with `spawn()`: right after `spawn()` in `run(input)`, before/as `pgid` is stored, check if `cancelRequested` was already set for `id`. If so, immediately send `SIGTERM` to `-child.pid`, set `killAt = Date.now() + this.grace`, and schedule `SIGKILL` after `this.grace`.
- Race with `exit` / `timeout` in `finalize(code, signal, error)`:
  - If `timedOut` fired before `cancelRequested` (i.e., `timedOut` is true): finish as today with `{ state: 'failed', reason: 'timed out after 10 minutes', output, truncated }`.
  - Else if `cancelRequested` is true: finish with `{ state: 'cancelled', output, truncated }` (no `exit_code`, no `reason`), regardless of whether the child exited with code 0, non-zero, or a signal after receiving `SIGTERM`/`SIGKILL`.
  - Else: keep existing `ran` / `failed` behavior.
  - `finish(id, result)` records `{ id, state: 'cancelled' }` in `finished` (trimmed to 500) and removes `id` from `this.active`.
  - Calling `cancel(id)` a second time while shutting down is idempotent: returns `{ state: 'running', cancelling: true }` without scheduling a duplicate `SIGKILL` timer.

#### S1.3 Live output delivery in `tick()`
- In `CommandRequests.tick()` (`machine/lib/commands.js`), in addition to delivering unacked terminal entries (`entry.state !== 'running' && !entry.acked`), iterate active `running` entries:
  - Read `snap = active.snapshot()`.
  - If `snap.bytes > active.lastSentBytes`:
    - `POST` to `<hub_url>/api/machine/command-outcome` with `x-wheelchair-machine-secret` and body:
      `{ id, thread_id: entry.thread_id, state: 'running', output: snap.output, truncated: snap.truncated, delivery_id: \`${id}:running:${snap.bytes}\` }`
    - If `res.status >= 200 && res.status < 300`, set `active.lastSentBytes = snap.bytes`.
    - On `409` or network/5xx error, do not delete `entries[id]`; leave `lastSentBytes` unchanged on error so the next tick retries with the latest snapshot.
    - Never delete `entries[id]` on a `running` delivery.
- Terminal delivery stays unchanged: once `finalize()` transitions `entries[id]` to `ran`, `failed`, or `cancelled`, `tick()` delivers the terminal outcome with `delivery_id = sha256("${id}:${entry.state}")` and deletes `entries[id]` on `2xx` or `409`.

---

### S2. Hub state machine, machine client, presses, and chat bubbles (`viewer/app/cards.js`, `viewer/app/machine-client.js`, `viewer/app/threads.js`, `connectors/hub-common.js`)

#### S2.1 Command states and `applyCommandState` (`viewer/app/cards.js`)
- Update `COMMAND_RANK`:
  `{ waiting: 0, running: 1, ran: 2, declined: 2, failed: 2, cancelled: 2, expired: 2 }`.
- Update `validCommandStatus(body)`:
  - Allow `state` in `['running', 'ran', 'failed', 'cancelled']`.
  - Allow optional `cancelling` (boolean, valid when `state === 'running'`), optional `exit_code` (integer), optional `output` (string), optional `truncated` (boolean), optional `reason` (string).
  - Keep `exit_code` required integer when `state === 'ran'`.
- Update `applyCommandState(hub, thread, cardId, status)`:
  - When `status.state === 'running'`:
    - If current rank is `0` (`waiting`): set `card.state = 'running'`, apply any `output` (`terminalSafe`), `truncated`, `cancelling` (`true`), save thread, and return `true`.
    - If current rank is `1` (`running`): update `card.output` (if `typeof status.output === 'string'`, via `terminalSafe`), `card.truncated` (if `typeof status.truncated === 'boolean'`), and `card.cancelling` (if `status.cancelling === true`). Only call `await hub.save(thread)` and return `true` if at least one of these fields actually changed; otherwise return `false`. Do **not** enqueue any lead message.
    - If current rank is `2` (already terminal): ignore and return `false` (protects against a late in-flight live-output POST arriving after completion).
  - When `next === 2` (`ran`, `declined`, `failed`, `cancelled`, `expired`):
    - Ignore if current rank is already `2` (`next <= currentRank`).
    - Set `card.state = status.state`, `delete card.cancelling`.
    - Copy terminal fields: `exit_code` (if integer), `output` (`terminalSafe`, if string), `truncated` (if boolean), `reason` (`terminalSafe`, if string). For `declined` and `expired`, do not attach output/reason.
    - Lead message line (`[card ${card.id}] ${line}`):
      - `ran`: `` `ran: exit ${card.exit_code}\n${card.output || ''}` ``
      - `declined`: `'declined'`
      - `failed`: `` `run failed: ${card.reason || 'no reason given'}${card.output ? `\n${card.output}` : ''}` ``
      - `cancelled`: `` `cancelled${card.output ? `\n${card.output}` : ''}` ``
      - `expired`: `'expired'`
    - Enqueue to the latest live lead (fallback: `card.session`, then last lead) unless `thread.archived`, or save thread directly if no lead / archived, exactly as today.
- Update `connectors/hub-common.js` `cardBubble(text)`:
  - Strip lines after the first for `ran:`, `sudo ran:`, `run failed:`, and `cancelled` so multi-line command output stays on the card and does not flood the user's chat bubble:
    `if (/^(?:(?:sudo )?ran:|run failed:|cancelled(?:\n|$))/.test(match[1])) return match[1].split('\n', 1)[0];`

#### S2.2 Machine client `commandCancel` (`viewer/app/machine-client.js`)
- Add `commandCancel(machineName, body)` mirroring `commandStart`:
  - Bounded by `this.commandStartTimeout || 10_000` via `Promise.race` + `passThrough(machineName, '/v1/commands/cancel', 'POST', body, limit)`.
  - If `result.status !== 200`, throw an Error tagged `error.machineAnswer = true` with `result.body?.error || 'no answer'`.

#### S2.3 Pressing `stop` & withdrawn press ordering (`viewer/app/threads.js`)
- In `press(hub, id, cardId, input, by)` (`viewer/app/threads.js`):
  - For `card.kind === 'command'`, run checks in this exact order **before** `if (card.retracted_at)`:
    1. `if (thread.archived) throw appError(409, 'thread is archived');`
    2. `if (by === 'assistant') throw appError(403, 'a command to run needs you');`
    3. Dispatch directly to `pressCommand(hub, thread, card, input)` (after updating `thread.user_at = new Date().toISOString()` only if `pressCommand` succeeds, or setting `thread.user_at` as today — keep `thread.user_at` behavior unchanged for successful presses).
  - For all non-`command` cards, keep `if (card.retracted_at) throw appError(422, 'this card was withdrawn');` unchanged.
- In `pressCommand(hub, thread, card, input)`:
  - Allowed actions: `['run', 'decline', 'talk', 'stop']`; any other action throws `400 'unknown card press'`.
  - If `input.action === 'stop'`:
    - Require `card.state === 'running'`, else throw `409 'this command is not running'`.
    - Call `hub.client.commandCancel(thread.machine, { id: card.id })` and validate with `validCommandStatus(status)`.
    - On error or invalid status, throw `502 \`Couldn't stop it on ${thread.machine}: ${detail}. Try again.\`` (`detail = error.machineAnswer ? error.message : 'no answer'`).
    - Call `await applyCommandState(hub, thread, card.id, status)` and return `{ queued: false, state: card.state, cancelling: Boolean(card.cancelling) }`.
  - If `input.action` is `'run'`, `'decline'`, or `'talk'`:
    - If `card.state === 'waiting'` and the card is already past expiry (see S3.2), expire it in place (`applyCommandState(hub, thread, card.id, { state: 'expired' })`) and throw `409 'this command is no longer waiting'`.
    - If `card.state !== 'waiting'` (including withdrawn cards, whose `state` is `'declined'`), throw `409 'this command is no longer waiting'`.
    - Otherwise proceed with existing `run` / `decline` / `talk` logic.

---

### S3. Waiting command card expiry & Settings control (`viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/app/cards.js`, `viewer/app/hub.js`, `viewer/pages/settings.js`)

#### S3.1 Setting: `command_expiry_minutes`
- **Schema & defaults (`viewer/app/settings.js`)**:
  - Export `COMMAND_EXPIRY_OPTIONS = [15, 30, 60, 240, 1440, 0]` (minutes; `0` means Never).
  - Default in `defaults()`: `command_expiry_minutes: 60`.
  - In `normalize(saved)`: keep `saved.command_expiry_minutes` if `COMMAND_EXPIRY_OPTIONS.includes(saved?.command_expiry_minutes)`, else `60`.
- **HTTP API (`viewer/app/routes.js`)**:
  - In `PUT /settings/preferences`: when `command_expiry_minutes` is present in the request body, validate `COMMAND_EXPIRY_OPTIONS.includes(body.command_expiry_minutes)` (else `400 'command_expiry_minutes must be 0, 15, 30, 60, 240, or 1440'`), save it in `settings.update`, and include `command_expiry_minutes` in the response payload.
  - `GET /settings` automatically includes `command_expiry_minutes` via `settings.describe(hub)`.
  - Do not add `command_expiry_minutes` to `viewer/app/assistant-actions.js` `preferenceKeys` (command-card controls stay user-only).
- **Settings UI (`viewer/pages/settings.js`)**:
  - In `renderThreadView` (category `threads`, block `thread-view`), add a row **Command card expiry**:
    - Label: `Command card expiry`
    - Description: `Waiting Run a command cards expire after this time and clear from Needs you.`
    - Control: `<select>` with options: `15 minutes` (`15`), `30 minutes` (`30`), `1 hour` (`60`), `4 hours` (`240`), `24 hours` (`1440`), `Never` (`0`), selected from `state.command_expiry_minutes`.
    - On `change`, immediately `PUT /wheelchair/api/settings/preferences` with `{ command_expiry_minutes: Number(select.value) }`, following the same error/save handling as the other `thread-view` controls.

#### S3.2 Hub-side expiry enforcement (`viewer/app/cards.js`, `viewer/app/hub.js`)
- Helper `isCommandExpired(card, expiryMinutes, now = Date.now())`:
  - Returns `true` iff `expiryMinutes > 0`, `card.kind === 'command'`, `card.state === 'waiting'`, `!card.replaced`, `!card.retracted_at`, `createdMs = Date.parse(card.created_at)` is finite, and `now - createdMs >= expiryMinutes * 60_000`.
- **Background sweep (`viewer/app/hub.js`)**:
  - Add `expireCommands(now = Date.now())` on `Hub`:
    - Load `expiryMinutes = (await settings.load(this)).command_expiry_minutes`. If `expiryMinutes === 0`, return immediately.
    - Scan all non-archived, non-frozen threads; for each thread that has at least one card matching `isCommandExpired(card, expiryMinutes, now)`, acquire `this.withThread(t.id, ...)` and re-check `isCommandExpired` under the lock, calling `applyCommandState(this, thread, card.id, { state: 'expired' })` for each expired waiting command card.
  - Run `expireCommands()` on `waitTimer` (60s) and also on an optional dedicated `commandExpiryTimer` when `options.commandExpiryPollMs` is passed (for fast tests), plus once right after `Hub.start()` so cards that aged out while the hub was stopped expire promptly on restart.
- **Just-in-time checks**:
  - `pressCommand` (`viewer/app/threads.js`): before handling `run`, `decline`, or `talk` on a `waiting` command card, load `expiryMinutes` from `settings.load(hub)`; if `isCommandExpired(card, expiryMinutes)`, call `await applyCommandState(hub, thread, card.id, { state: 'expired' })` and throw `409 'this command is no longer waiting'`.
  - `retract` (`viewer/app/cards.js`, `acceptCard`): for a `command` card with `target.state === 'waiting'`, check `isCommandExpired(target, expiryMinutes)` before retracting; if expired, call `await applyCommandState(hub, thread, target.id, { state: 'expired' })` and throw `422 'the command is already expired'`.
- **Needs you (`viewer/app/views.js`)**:
  - Already checks `card.state === 'waiting'`, so transitioning to `'expired'` automatically removes the card from Needs you.

---

### S4. Thread UI: Stop button, live output, Cancelled and Expired states (`viewer/pages/thread.js`)

- In `case 'command':` (`viewer/pages/thread.js`):
  - **`state === 'running'` (and `!card.retracted_at`)**:
    - Status line: `<p class="sudo-outcome">` showing `'Stopping…'` when `card.cancelling || commandSending[card.id] === 'stop'`, otherwise `'Running…'`.
    - Live output (when present):
      - If `card.output`: `<pre class="sudo-output">` with `card.output`.
      - If `card.truncated`: `<p class="dim sudo-cut">Output cut</p>`.
    - Actions bar `<div class="actions">`:
      - One-tap `Stop` button (`danger` style): label `'Stopping…'` when `card.cancelling || commandSending[card.id] === 'stop'`, else `'Stop'`; disabled when `Boolean(card.cancelling) || Boolean(commandSending[card.id]) || thread().archived`; click calls `commandPress(live(card), 'stop')` directly with no confirmation step.
      - Error placement (`.card-error`) continues to insert directly above `.actions`, so a Stop failure (502) shows above the Stop button and lets Collin tap Stop again.
  - **Terminal states (`else` branch)**:
    - `state === 'ran'`: unchanged (`'Ran: exit ' + card.exit_code`, `bad` if non-zero, output + cut notice).
    - `state === 'declined'`: unchanged (`'Declined'`, no output).
    - `state === 'cancelled'`: `<p class="sudo-outcome">Cancelled</p>`, followed by `<pre class="sudo-output">` if `card.output` and `<p class="dim sudo-cut">Output cut</p>` if `card.truncated`.
    - `state === 'expired'`: `<p class="sudo-outcome">Expired</p>`, no output.
    - `state === 'failed'`: unchanged (`'Failed: ' + (card.reason || 'no reason given')`, `bad`, output + cut notice).

---

### S5. Protocol, API docs, and User Guide updates

- `protocol/app/cards-lead.md` (`### command` section):
  - Document the `Stop` button while running (one tap), live output while running, the `cancelled` and `expired` states, the configurable waiting expiry (default 1 hour in Settings → Threads), and the two new lead messages: `[card <id>] cancelled` (followed by any output) and `[card <id>] expired`.
- `protocol/app/lead.md` (`## Asking the user to run an ordinary command`):
  - Add `cancelled` (with any output) and `expired` to the outcomes the lead acts on.
- `protocol/app/cards.md` (`The press forms, in full`):
  - Add `cancelled` and `expired` to the `command` bullet.
- `viewer/app/API.md`:
  - Document `command_expiry_minutes` in `/settings` and `/settings/preferences`.
- `docs/guide/sudo.md` and `docs/guide/settings.md` (and `docs/guide/README.md` if anchor/headings change):
  - Update `docs/guide/sudo.md` ("What can I do with a Run a command card?") to explain one-tap Stop while running, live output on the card, waiting card expiry (default 1 hour, configurable in Settings → Threads), and the `Cancelled` and `Expired` outcomes; keep `Source:` line references accurate.
  - Add `Command card expiry` under `docs/guide/settings.md` with accurate `Source:` line references.

---

### Validation Commands

Targeted commands covering all touched areas (whole-suite / full run is handled by the pusher before push):

1. Machine command runner unit/integration tests (cancel, live output, process-group cleanup, races, auth):
   ```bash
   node --test machine/test/commands.test.js
   ```
2. Hub command card & settings tests (stop press, live output updates, expiry sweep + just-in-time expiry + setting validation, withdrawn press ordering 409/403, chat bubble stripping):
   ```bash
   node --test viewer/test/app-command-card.test.js viewer/test/app-settings.test.js
   ```
3. Browser tests (Chromium + Firefox via Playwright for command card UI and Settings → Threads control):
   ```bash
   npx --prefix viewer playwright test viewer/test/app-command-card.spec.js viewer/test/app-settings.spec.js
   ```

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

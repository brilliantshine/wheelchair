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
2. **Live output while running** (machine pushes bounded partial output to the hub on its poll tick; hub persists it on the running card; browser renders it live while preserving scroll position and Stop button focus).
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
  - `stopReason` (`null | 'cancelled' | 'timeout'`, initially `null`; first-wins), `signaled` (boolean, initially `false`), `killTimer` (optional timeout handle for SIGKILL after `this.grace`), `timeoutTimer` (handle for the 10-minute command timeout).
- Keep `this.active` in memory only; do not write live output chunks to `<stateDir>/command-requests.json` on every tick.

#### S1.2 `cancel(id)` method and `POST /v1/commands/cancel`
- Add `POST /v1/commands/cancel` in `machine/service.js`, authorized with `await this.authorize(request, 'hub')` (same hub-only secret check as `/v1/commands/start`).
- Request body: `{ id }` where `id` is a non-empty string; otherwise return HTTP `400` (`'invalid command cancel'`).
- `CommandRequests.cancel(id)` runs under `change()`:
  - If `Object.hasOwn(entries, id)`:
    - If `entries[id].state !== 'running'`, return `resultOf(entries[id])` (idempotent: already terminal, e.g., `ran`, `failed`, or `cancelled`).
    - Otherwise (`state === 'running'`):
      - Persist `entries[id].cancelling = true` in `command-requests.json` (and include `cancelling` in `resultOf(entry)` when `entry.state === 'running' && entry.cancelling` so `start()` / `cancel()` dedupe reports it and a machine-service restart during the kill grace period preserves the user's Stop decision).
      - Ensure an active record exists for `id` (even if `spawn()` has not yet populated `child.pid`).
      - **First-wins stop reason:** if `active.stopReason === null`, set `active.stopReason = 'cancelled'` and immediately `clearTimeout(active.timeoutTimer)` so the 10-minute timeout cannot fire during the SIGTERM grace period. (Conversely, when the 10-minute timeout fires first, it checks `if (active.stopReason !== null) return;` and sets `active.stopReason = 'timeout'`.)
      - If `active.pgid` is already known and `!active.signaled`: set `active.signaled = true`, send `SIGTERM` to `-active.pgid` (`signalGroup(active.pgid, 'SIGTERM')`), record `killAt = Date.now() + this.grace`, and schedule `SIGKILL` after `this.grace` (unref'd timer, cleared on `finalize`).
      - Return `{ state: 'running', cancelling: true }`.
  - Else if `id` is in `finished`:
    - Return the remembered summary (`{ state, exit_code?, reason? }` without `id`, matching `start()` dedupe).
  - Else:
    - Throw `404` (`'unknown command'`).
- Machine-service restart recovery (`load()` / `recover(id, entry)`):
  - When recovering a `running` entry after a machine-service restart, run `await this.cleanup(entry.pgid)` as today, then if `entry.cancelling` is true, finish with `{ state: 'cancelled' }` (deleting `cancelling` in `finish()`); otherwise finish with `{ state: 'failed', reason: 'the machine service restarted while it ran' }` as today.
- Race with `spawn()`: right after `spawn()` in `run(input)`, before/as `pgid` is stored, check if `active.stopReason === 'cancelled'` and `!active.signaled`. If so, immediately set `active.signaled = true`, clear `active.timeoutTimer`, send `SIGTERM` to `-child.pid`, set `killAt = Date.now() + this.grace`, and schedule `SIGKILL` after `this.grace`.
- Race with `exit` / `timeout` in `finalize(code, signal, error)`:
  - Clear both `active.timeoutTimer` and `active.killTimer`.
  - If `active.stopReason === 'timeout'`: finish as today with `{ state: 'failed', reason: 'timed out after 10 minutes', output, truncated }`.
  - Else if `active.stopReason === 'cancelled'`: finish with `{ state: 'cancelled', output, truncated }` (no `exit_code`, no `reason`), regardless of whether the child exited with code 0, non-zero, or a signal after receiving `SIGTERM`/`SIGKILL`.
  - Else: keep existing `ran` / `failed` behavior.
  - `finish(id, result)` deletes `entries[id].cancelling`, records `{ id, state: 'cancelled' }` in `finished` (trimmed to 500), and removes `id` from `this.active`.
  - Calling `cancel(id)` a second time while shutting down is idempotent: returns `{ state: 'running', cancelling: true }` without scheduling a duplicate `SIGKILL` timer.
  - Unit tests must cover both orders (cancel before timeout → `cancelled`; timeout before cancel → `failed` timeout) and a machine-service restart during the cancel grace period (`recover` with `cancelling: true` → `cancelled`).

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
- Update `COMMAND_RANK` using ordered lifecycle levels so `waiting` < any pre-running state (such as `starting` if merged with companion thread `439ce28d7757`) < `running` < terminal states (`ran`, `declined`, `failed`, `cancelled`, `expired`):
  - On this branch: `{ waiting: 0, running: 2, ran: 3, declined: 3, failed: 3, cancelled: 3, expired: 3 }` (leaving rank `1` open for any pre-running state, and checking terminal status via `next === COMMAND_TERMINAL_RANK` / `COMMAND_TERMINAL_STATES.has(status.state)` rather than a hardcoded `2`).
- Update `validCommandStatus(body)`:
  - Allow `state` in `['running', 'ran', 'failed', 'cancelled']`.
  - Allow optional `cancelling` (boolean, valid when `state === 'running'`), optional `exit_code` (integer), optional `output` (string), optional `truncated` (boolean), optional `reason` (string).
  - Keep `exit_code` required integer when `state === 'ran'`.
- Update `applyCommandState(hub, thread, cardId, status)`:
  - When `status.state === 'running'`:
    - If `currentRank < COMMAND_RANK.running`: set `card.state = 'running'`, apply any `output` (`terminalSafe`), `truncated`, `cancelling` (`true`), save thread, and return `true`.
    - If `currentRank === COMMAND_RANK.running`: update `card.output` (if `typeof status.output === 'string'`, via `terminalSafe`), `card.truncated` (if `typeof status.truncated === 'boolean'`), and `card.cancelling` (if `status.cancelling === true`). Only call `await hub.save(thread)` and return `true` if at least one of these fields actually changed; otherwise return `false`. Do **not** enqueue any lead message.
    - If `currentRank > COMMAND_RANK.running` (already terminal): ignore and return `false` (protects against a late in-flight live-output POST arriving after completion).
  - When `COMMAND_TERMINAL_STATES.has(status.state)` (`ran`, `declined`, `failed`, `cancelled`, `expired`):
    - Ignore if `currentRank >= COMMAND_RANK[status.state]` (already terminal).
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
    3. Dispatch directly to `pressCommand(hub, thread, card, input)` (keeping `thread.user_at` updated on successful presses as today).
  - For all non-`command` cards, keep `if (card.retracted_at) throw appError(422, 'this card was withdrawn');` unchanged.
- In `pressCommand(hub, thread, card, input)`:
  - Allowed actions: `['run', 'decline', 'talk', 'stop']`; any other action throws `400 'unknown card press'`.
  - If `input.action === 'stop'`:
    - Require `card.state === 'running'`, else throw `409 'this command is not running'`.
    - Call `hub.client.commandCancel(thread.machine, { id: card.id })` and validate with `validCommandStatus(status)`.
    - On error or invalid status, throw `502 \`Couldn't stop it on ${thread.machine}: ${detail}. Try again.\`` (`detail = error.machineAnswer ? error.message : 'no answer'`).
    - Call `await applyCommandState(hub, thread, card.id, status)` and return `{ queued: false, state: card.state, cancelling: Boolean(card.cancelling) }`.
  - If `input.action` is `'run'`, `'decline'`, or `'talk'`:
    - Only when `card.state === 'waiting'`: check `isCommandExpired(card, expiryMinutes)` (see S3.2); if expired, expire it in place (`await applyCommandState(hub, thread, card.id, { state: 'expired' })`) and throw `409 'this command is no longer waiting'`. Never expire non-`waiting` states (including any pre-running `starting` state if merged with companion thread `439ce28d7757`).
    - Keep the existing pre-running state gate (on this branch, `if (card.state !== 'waiting') throw appError(409, 'this command is no longer waiting')`, which also catches withdrawn cards whose `state` is `'declined'`; if merged after companion thread `439ce28d7757`, preserve its allowed recovery actions on `starting` cards).
    - Otherwise proceed with existing `run` / `decline` / `talk` logic.

---

### S3. Waiting command card expiry & Settings control (`viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/app/cards.js`, `viewer/app/hub.js`, `viewer/pages/settings.js`)

#### S3.1 Setting: `command_expiry_minutes`
- **Schema & defaults (`viewer/app/settings.js`)**:
  - Export `COMMAND_EXPIRY_OPTIONS = [15, 30, 60, 240, 1440, 0]` (minutes; `0` means Never).
  - Default in `defaults()`: `command_expiry_minutes: 60`.
  - In `normalize(saved)`: keep `saved.command_expiry_minutes` if `COMMAND_EXPIRY_OPTIONS.includes(saved?.command_expiry_minutes)`, else `60`.
  - In `describe(hub)` (`viewer/app/settings.js:634-644`): explicitly include `command_expiry_minutes: settings.command_expiry_minutes` in the returned object so `GET /settings` returns the saved value.
- **HTTP API (`viewer/app/routes.js`)**:
  - In `PUT /settings/preferences`: when `command_expiry_minutes` is present in the request body, validate `COMMAND_EXPIRY_OPTIONS.includes(body.command_expiry_minutes)` (else `400 'command_expiry_minutes must be 0, 15, 30, 60, 240, or 1440'`), save it in `settings.update`, and include `command_expiry_minutes` in the response payload.
  - Do not add `command_expiry_minutes` to `viewer/app/assistant-actions.js` `preferenceKeys` (command-card controls stay user-only).
- **Settings UI (`viewer/pages/settings.js`)**:
  - Add `d.command_expiry_minutes` to `blockSlice('thread-view')` (`viewer/pages/settings.js:254`) so live settings refresh repaints the block when `command_expiry_minutes` changes in another tab or window.
  - In `renderThreadView` (category `threads`, block `thread-view`), add a row **Command card expiry**:
    - Label: `Command card expiry`
    - Description: `Waiting Run a command cards expire after this time and clear from Needs you. Changes also apply to cards already waiting.`
    - Control: `<select>` with options: `15 minutes` (`15`), `30 minutes` (`30`), `1 hour` (`60`), `4 hours` (`240`), `24 hours` (`1440`), `Never` (`0`), selected from `data.command_expiry_minutes`.
    - On `change`, immediately `PUT /wheelchair/api/settings/preferences` with `{ command_expiry_minutes: Number(select.value) }`, following the same error/save handling as the other `thread-view` controls.

#### S3.2 Hub-side expiry enforcement (`viewer/app/cards.js`, `viewer/app/hub.js`)
- Helper `isCommandExpired(card, expiryMinutes, now = Date.now())`:
  - Returns `true` iff `expiryMinutes > 0`, `card.kind === 'command'`, `card.state === 'waiting'` (strictly `waiting` — never expires `running` or any pre-running state such as `starting`), `!card.replaced`, `!card.retracted_at`, `createdMs = Date.parse(card.created_at)` is finite, and `now - createdMs >= expiryMinutes * 60_000`.
- **Background sweep (`viewer/app/hub.js`)**:
  - Add `expireCommands(now = Date.now())` on `Hub`:
    - Load `expiryMinutes = (await settings.load(this)).command_expiry_minutes`. If `expiryMinutes === 0`, return immediately.
    - Scan all non-archived, non-frozen threads; for each thread that has at least one card matching `isCommandExpired(card, expiryMinutes, now)`, acquire `this.withThread(t.id, async () => { ... })`.
    - **Inside the lock**: re-load `const thread = await this.thread(t.id)` and re-check `!thread.archived` and not frozen (`handoff.isFrozen` / `refuseFrozen`). Iterate candidate cards, and **before expiring each card** re-read `const freshExpiry = (await settings.load(this)).command_expiry_minutes` (breaking if `freshExpiry === 0`, so a concurrent save to `Never` or a longer duration during an earlier card's lead delivery is respected). If `isCommandExpired(card, freshExpiry, now)`, call `await applyCommandState(this, thread, card.id, { state: 'expired' })`.
  - Run `expireCommands()` on `waitTimer` (60s) and once during `Hub.init()` (non-blocking or awaited safely so cards that aged out while the hub was stopped expire promptly on restart). Do **not** add an extra timer or config option — tests invoke `hub.expireCommands(futureTimestamp)` directly.
- **Just-in-time check on press (`viewer/app/threads.js`)**:
  - In `pressCommand`, before handling `run`, `decline`, or `talk` on a `waiting` command card, load `expiryMinutes` from `settings.load(hub)`; if `isCommandExpired(card, expiryMinutes)`, call `await applyCommandState(hub, thread, card.id, { state: 'expired' })` and throw `409 'this command is no longer waiting'`.
  - Retract (`viewer/app/cards.js`) stays unchanged: retracting an unswept waiting command card marks it `declined` + `retracted_at` as today, clearing it from Needs you without extra lock choreography.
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
      - One-tap `Stop` button (`danger` style, with `data-command-stop={card.id}` or similar selector): label `'Stopping…'` when `card.cancelling || commandSending[card.id] === 'stop'`, else `'Stop'`; disabled when `Boolean(card.cancelling) || Boolean(commandSending[card.id]) || thread().archived`; click calls `commandPress(live(card), 'stop')` directly with no confirmation step.
      - Error placement (`.card-error`) continues to insert directly above `.actions`, so a Stop failure (502) shows above the Stop button and lets Collin tap Stop again.
  - **Preserving scroll position and focus during live-output redraws (`viewer/pages/thread.js`)**:
    - Before `reconcile` replaces a `command` card node in `chatEl`, capture for each existing `command` card:
      - Whether its `.sudo-output` element was scrolled to the bottom (`scrollHeight - scrollTop - clientHeight <= 8`) or its exact `scrollTop` if the user scrolled up to read earlier lines.
      - Whether its Stop button currently has `document.activeElement` focus.
    - After `reconcile` inserts the updated `command` card node:
      - If `.sudo-output` exists: if it was at the bottom before redraw, scroll it to `scrollHeight`; otherwise restore the saved `scrollTop`.
      - If the card's Stop button was focused and is still present and enabled, restore focus to it (`focus({ preventScroll: true })`).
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
- `docs/guide/sudo.md`, `docs/guide/settings.md`, `docs/guide/README.md`, and shifted `Source:` references:
  - Update `docs/guide/sudo.md` ("What can I do with a Run a command card?") to explain one-tap Stop while running, live output on the card, waiting card expiry (default 1 hour, configurable in Settings → Threads), and the `Cancelled` and `Expired` outcomes; keep `Source:` line references accurate.
  - Add a question-form entry `### How long does a Run a command card wait before expiring?` to `docs/guide/settings.md` (mentioning the default 1 hour, the `Never` option, and that changing the setting also applies to cards already waiting) with accurate `Source:` line references.
  - Add the matching index link for that heading to `docs/guide/README.md` under Settings.
  - Check and update every `Source:` line reference across all of `docs/guide/` that points into any source file modified by this change (not only `protocol/app/cards-lead.md` and `viewer/pages/settings.js`, but also `viewer/app/{cards,threads,settings,routes,hub}.js`, `viewer/pages/thread.js`, `machine/{lib/commands,service}.js`, `connectors/hub-common.js`, and `protocol/app/{lead,cards}.md`), per `CONTRIBUTING.md:43`.

---

### Validation Commands

Targeted commands covering all touched areas (whole-suite / full run is handled by the pusher before push):

1. Machine command runner & name-guard tests (cancel, live output, timeout-vs-cancel ordering, restart recovery during cancel grace, process-group cleanup, auth):
   ```bash
   node --test machine/test/commands.test.js machine/test/name-guard.test.js
   ```
2. Hub command card & settings tests (stop press, live output updates, expiry sweep + per-card setting re-check under lock + just-in-time expiry on press, setting validation & `describe()`, withdrawn press ordering 409/403, chat bubble stripping):
   ```bash
   node --test viewer/test/app-command-card.test.js viewer/test/app-settings.test.js
   ```
3. Browser tests (Chromium + Firefox via `viewer/playwright.config.js` for command card UI, live output scroll/focus preservation, and Settings → Threads control + live refresh):
   ```bash
   npm --prefix viewer run test:browser -- app-command-card.spec.js app-settings.spec.js
   ```
4. Protocol & guide review check (`CONTRIBUTING.md:43,97`): review the rendered markdown of edited `protocol/app/{cards-lead,lead,cards}.md` and `docs/guide/{sudo,settings,README}.md`, confirm `[card <id>] cancelled` and `[card <id>] expired` match between `viewer/app/cards.js` and the protocol rules, and verify all `Source:` line citations across all of `docs/guide/` pointing into any file modified by this change resolve to the right lines.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | S3.2 adds unnecessary `commandExpiryTimer` / `options.commandExpiryPollMs` for tests when `expireCommands(now)` can be called directly | upheld | Removed extra timer and option; `expireCommands(now)` runs on `waitTimer` and `Hub.init()`, and tests call it directly |
| intent | minor | Settings description and guide do not tell Collin that changing expiry also applies to cards already waiting | upheld | Added explicit note to S3.1 Settings description and S5 `docs/guide/settings.md` |
| intent | minor | S5 `docs/guide/settings.md` entry should use question-form heading and unconditionally update `docs/guide/README.md` | upheld | Named question-form heading and required `docs/guide/README.md` index update in S5 |
| intent | minor | Check once built: live output redraws every 2s could reset scroll/selection inside `.sudo-output` on a phone | upheld | Added explicit scroll-position and Stop-focus preservation across live-output redraws in S4 |
| mechanics | blocking | Expiring a command card inside `acceptCard` retract calls `applyCommandState` while holding `updateThread` lock, causing deadlock | upheld | Fixed S3.2: mutate `target.state = 'expired'` inside `updateThread`, return `{ expiredCommand }`, enqueue lead message after `updateThread` commits, then throw 422 |
| mechanics | blocking | `GET /settings` omits `command_expiry_minutes` because `settings.describe()` lists fields explicitly | upheld | Added explicit `settings.describe()` update in S3.1 |
| mechanics | major | Timeout timer stays armed during cancel grace period so Stop accepted first could be reported as timeout | upheld | Added first-wins `stopReason` and `clearTimeout(timeoutTimer)` on cancel (and vice versa) plus tests for both orders in S1.2 |
| mechanics | major | Expiry sweep could use stale `expiryMinutes` or miss archived/frozen change while waiting for thread lock | upheld | Required re-reading `settings.load(this)` and re-checking archived/frozen inside `hub.withThread` in S3.2 |
| mechanics | major | Companion thread `439ce28d7757` uses rank 1 for `starting` and rank 2 for `running`; verbatim rank tables could conflict | upheld | Updated S2.1 to leave rank 1 open (`waiting: 0, running: 2, terminal: 3`) and S3.2 to expire strictly `state === 'waiting'` |
| mechanics | major | Open Settings tab would stay stale on `command_expiry_minutes` change because `blockSlice('thread-view')` uses an explicit field list | upheld | Added `d.command_expiry_minutes` to `blockSlice('thread-view')` in S3.1 |
| mechanics | minor | Live output card replacement resets `.sudo-output` scroll and loses Stop button focus | upheld | Specified scroll-position and Stop-focus preservation in S4 |
| mechanics | minor | `Hub.start()` does not exist (server calls `Hub.init()`) and extra timer lacked shutdown handling | upheld | Changed `Hub.start()` to `Hub.init()` and dropped extra timer in S3.2 |
| mechanics | minor | Root `npx --prefix viewer playwright test ...` misses `viewer/playwright.config.js` and skips Firefox | upheld | Updated Validation Command 3 to `npm --prefix viewer run test:browser -- app-command-card.spec.js app-settings.spec.js` |
| mechanics | minor | Validation list omits mapped `node --test machine/test/name-guard.test.js` | upheld | Added `machine/test/name-guard.test.js` to Validation Command 1 |
| mechanics | minor | Validation list omits protocol review and lead outcome consumption check | upheld | Added Validation Command 4 covering rendered protocol review and outcome matching |
| mechanics | minor | Guide index update was conditional and shifted `Source:` refs outside edited guide pages were not mentioned | upheld | Made `docs/guide/README.md` update unconditional and required updating shifted `Source:` refs across `docs/guide/` in S5 |

### Round 2 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- S1.1–S1.2: Added first-wins `stopReason` (`'cancelled' | 'timeout'`) and cleared `timeoutTimer` on cancel (and vice versa), with tests for both orders.
- S2.1: Updated `COMMAND_RANK` to leave rank 1 open (`waiting: 0, running: 2, terminal: 3`) for clean composition with companion thread `439ce28d7757`'s pre-running state.
- S3.1: Explicitly added `command_expiry_minutes` to `settings.describe(hub)` (`GET /settings`) and `blockSlice('thread-view')` (`viewer/pages/settings.js`), and clarified in the Settings description that changes apply to cards already waiting.
- S3.2: Fixed retract-time expiry deadlock by mutating `target.state = 'expired'` inside `updateThread` and enqueuing `[card <id>] expired` outside `updateThread` before throwing 422; re-read `settings.load` and archived/frozen guards inside `hub.withThread` in `expireCommands`; dropped the extra `commandExpiryTimer` / option and fixed `Hub.start()` to `Hub.init()`.
- S4: Specified preserving `.sudo-output` scroll position (auto-scroll if at bottom, else keep `scrollTop`) and Stop button focus across live-output redraws.
- S5 & Validation Commands: Named question-form heading in `docs/guide/settings.md`, made `docs/guide/README.md` update unconditional, required checking shifted `Source:` citations across `docs/guide/`, fixed Playwright command to `npm --prefix viewer run test:browser -- ...`, added `machine/test/name-guard.test.js`, and added protocol/guide validation check.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | S5 and Validation Command 4 only checked `Source:` shifts from `cards-lead.md` and `settings.js`, missing other edited files cited across `docs/guide/` | upheld | Updated S5 and Validation Command 4 to require checking and updating `Source:` citations across all of `docs/guide/` for every file edited by this change |
| intent | minor | Retract-time expiry check in `acceptCard` adds lock/enqueue complexity that IDEA.md does not ask for; letting retract mark `declined` is simpler | upheld | Removed retract-time expiry check from S3.2 (and Validation Command 2); retract keeps existing `declined` behavior |
| mechanics | major | S1 keeps Stop decision only in memory; a machine-service restart during kill grace records `failed` instead of `cancelled` | upheld | Updated S1.2 to persist `entries[id].cancelling = true` in `command-requests.json`, include it in `resultOf`, and finish as `cancelled` on `recover()` when `entry.cancelling` is true, with a unit test |
| mechanics | major | S2.3 rejects Run/Decline/Talk unless `waiting`, which would break companion thread `439ce28d7757`'s `starting` recovery actions if merged after it | upheld | Scoped S2.3 expiry strictly to `card.state === 'waiting'` and noted preserving companion `starting` recovery actions on merge |
| mechanics | major | `expireCommands` reads `freshExpiry` once per thread before awaiting `applyCommandState` / lead delivery, so saving `Never` mid-delivery could still expire remaining cards in that thread | upheld | Updated S3.2 to re-read `settings.load(this)` before expiring each matching card inside the thread lock (breaking if `0`) |
| mechanics | minor | Rare path: hub restart between retract-time expiry save and separate enqueue could skip lead notification | declined | Moot: retract-time expiry check was removed per Round 2 intent finding #2; retract keeps existing `declined` path |
| mechanics | minor | S3.1 named `state.command_expiry_minutes` instead of `data.command_expiry_minutes` in `renderThreadView` | upheld | Fixed S3.1 to read `data.command_expiry_minutes` |
| mechanics | minor | S5 cross-guide citation check only named `cards-lead.md` and `settings.js`, missing other edited source files cited in `docs/guide/` | upheld | Resolved by the same S5 and Validation Command 4 update requiring `Source:` citation checks across all of `docs/guide/` for every edited file |

### Round 3 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- S1.2 & Validation Command 1: Persisted `entries[id].cancelling = true` in `command-requests.json` (and `resultOf` while running) so `recover()` after a machine-service restart during cancel grace finishes with `cancelled` instead of `failed`, plus a unit test.
- S2.3: Scoped press-time expiry strictly to `card.state === 'waiting'` and specified preserving companion thread `439ce28d7757`'s `starting` recovery actions when merged.
- S3.1: Fixed `renderThreadView` binding name from `state.command_expiry_minutes` to `data.command_expiry_minutes`.
- S3.2 & Validation Command 2: Removed the retract-time expiry check in `acceptCard` (retract keeps existing `declined` behavior); updated `expireCommands` to re-read `settings.load(this)` before expiring each matching card inside the thread lock.
- S5 & Validation Command 4: Required checking and updating `Source:` line citations across all of `docs/guide/` for every source file modified by this change.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings | — | — |
| mechanics | blocking | S1.2 persists `cancelling: true` even when timeout already won, so a restart during timeout grace turns a timeout into `cancelled` | downgraded | True severity `minor`: the 3-way collision (10m timeout + Stop in 10s grace + machine restart in that same 10s) is a rare path per `realism.md`; without a restart `finalize()` already lets timeout win, so normal-use impact is only briefly showing "Stopping…" before timeout finishes. Pending split offer; if kept, persist `cancelling: true` only when cancel wins |
| mechanics | major | S1.2 `recover(id, entry)` uses the startup entry snapshot while awaiting cleanup, so a Stop pressed during restart recovery is overwritten with `failed` | upheld | Pending split offer (S1 drew upheld major findings in Rounds 1, 2, and 3 while the rest of the Spec settled); if kept, read `entries[id].cancelling` inside `finish()`'s serialized `change()` callback |
| mechanics | major | S2.1 status allowlist drops companion branch `439ce28d7757`'s `allowDeclined` option | declined | Not a defect on this branch: `allowDeclined` does not exist in `viewer/app/cards.js:472-479` on `main` or `wc/4a43351700e5` (only in unmerged parallel plan `wc/439ce28d7757`), and Decision 2 kept the plans separate; git merge preserves it if `439ce28d7757` lands first |
| mechanics | minor | S5 updates `/settings` in `viewer/app/API.md` but leaves line 23 saying every withdrawn card press returns 422 and omits the `stop` action | upheld | Pending split offer; update `viewer/app/API.md:23` in S5 |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

---
slug: command-card-stop
status: ready-for-review
created: 2026-12-02
---

# Stop button for running command cards

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip designer mockups for this change. | The visible change is trivial: adding one existing `.danger` button (`Stop` / `Stopping…`) in `.actions` on the `running` card and a `Cancelled` outcome line matching `Declined`/`Expired` in the terminal card. | defaulted |
| 2 | Reuse the existing 10-second `killGraceMs` (`WHEELCHAIR_COMMAND_KILL_GRACE_MS \|\| 10000`) for `SIGTERM` → `SIGKILL` on Stop. | Matches existing timeout process-group cleanup and keeps testability via `options.killGraceMs` and env override. | defaulted |
| 3 | Represent an in-flight stop as `state: 'running'` with `cancelling: true` on both machine and hub (cleared on any terminal transition). | Keeps `COMMAND_RANK` simple (`waiting` 0, `starting` 1, `running` 2, terminal 3), keeps live output flowing and archive blocked during kill grace, and survives page reloads and live-poll redraws. If the Stop request fails to reach the machine, `cancelling` is not set so the user can tap Stop again. | defaulted |
| 4 | Place the `.actions` row with the **Stop** button directly below the `Running…` / `Stopping…` status line and above the live output box. | Keeps the one-tap Stop button immediately reachable on phone screens without scrolling past up to 320 px of live output, and prevents the button from jumping as output arrives. | defaulted |
| 5 | Use a single first-wins `stopReason` (`null \| 'timeout' \| 'cancelled'`) in the machine runner and persist `entries[id].cancelling = true` only when Stop wins; on restart, `recover()` reads the current persisted `cancelling` flag under the lock after cleanup. | Eliminates stop-vs-timeout, pre-spawn cancel, and restart-during-grace races identified in `docs/plans/command-card-solid/PLAN.md` Rounds 1–3. Omitting `output` on restart-recovered `cancelled` preserves any partial live output already delivered to the hub. | defaulted |
| 6 | Notify the lead with `[card <id>] cancelled`, or `[card <id>] cancelled\n<output>` when partial output exists (terminal-safe). | Matches existing `ran` and `run failed` lead message formatting and `IDEA.md`. | defaulted |
| 7 | Accept `action: 'stop'` in `pressCommand` only when `card.state === 'running'` (else 409 `this command is not running`), behind the existing archive (409) and assistant (403) guards. | Consistent with existing command-card press validation and ordering. | defaulted |

## Spec

### Non-goals
- No Stop button on root `sudo` cards.
- No pause/resume or interactive stdin for running commands.
- No changes to the 10-minute command timeout, 64 KiB output cap (32 KiB head + 32 KiB tail), waiting-card expiry, or `starting`-state recovery.

### 1. Machine runner (`machine/lib/commands.js`) and service route (`machine/service.js`)

1. **`resultOf(entry)` (`machine/lib/commands.js`)**:
   - Include `'cancelling'` in the projected keys (`['state', 'exit_code', 'output', 'truncated', 'reason', 'cancelling']`) so a running entry with `cancelling: true` reports `{ state: 'running', cancelling: true }`.
   - Delete `entry.cancelling` in `finish()` and `recover()` when transitioning to any terminal state so terminal entries never carry `cancelling`.

2. **First-wins `stopReason` in `run(input)` (`machine/lib/commands.js`)**:
   - Track `let stopReason = null;` (values: `null`, `'timeout'`, `'cancelled'`) alongside `let settled = false;`, `let killTimer = null;`, `let killAt;`.
   - Before calling `spawn()`, check `if (this.entries[input.id]?.cancelling)`: if true, call `await this.finish(input.id, { state: 'cancelled', output: '', truncated: false })` and return without spawning.
   - Define `beginCancel()`:
     - If `settled || stopReason !== null`, return.
     - Set `stopReason = 'cancelled'`, `clearTimeout(timer)`, `killAt = Date.now() + this.grace`, `signalGroup(child.pid, 'SIGTERM')`, `killTimer = setTimeout(() => signalGroup(child.pid, 'SIGKILL'), this.grace)`.
   - In the 10-minute `timer` callback:
     - If `settled || stopReason !== null`, return.
     - Set `stopReason = 'timeout'`, `killAt = Date.now() + this.grace`, `signalGroup(child.pid, 'SIGTERM')`, `killTimer = setTimeout(() => signalGroup(child.pid, 'SIGKILL'), this.grace)`.
   - Store cancellation hooks on `this.active.get(input.id)`:
     - `snapshot`, `lastSentBytes`, `canCancel: () => !settled && stopReason !== 'timeout'`, `beginCancel`.
   - In `finalize(code, signal, error)`:
     - `if (settled) return; settled = true; clearTimeout(timer); clearTimeout(killTimer);`
     - `await this.cleanup(child.pid, killAt);`
     - `await Promise.race([closed, delay(this.drain)]);`
     - `child.stdout.destroy();`
     - Compute `result`:
       - `error` → `{ state: 'failed', reason: error.message }`
       - `stopReason === 'cancelled'` → `{ state: 'cancelled', output, truncated: total > first.length + last.length }`
       - `stopReason === 'timeout'` → `{ state: 'failed', reason: 'timed out after 10 minutes', output, truncated: total > first.length + last.length }`
       - otherwise → `{ state: 'ran', exit_code: code === null ? 128 + (os.constants.signals[signal] || 0) : code, output, truncated: total > first.length + last.length }`
     - `await this.finish(input.id, result);`
   - When persisting `pgid` after `spawn()`:
     - `const cancelledEarly = await this.change(entries => { if (entries[input.id]?.state !== 'running') return false; entries[input.id].pgid = child.pid || null; return Boolean(entries[input.id].cancelling); });`
     - If `cancelledEarly`, call `beginCancel()`.

3. **`cancel(input)` (`machine/lib/commands.js`)**:
   - Serialized via `this.change(async (entries, finished) => { ... })`.
   - Validate `typeof input?.id === 'string' && input.id.length > 0 && typeof input?.thread_id === 'string' && input.thread_id.length > 0`; else throw HTTP 400 (`invalid command cancel request`).
   - If `Object.hasOwn(entries, input.id)`:
     - If `entries[input.id].thread_id !== input.thread_id`, throw HTTP 409 (`command belongs to another thread`).
     - If `entries[input.id].state !== 'running'`, return `resultOf(entries[input.id])` (idempotent terminal reconciliation).
     - Look up `const active = this.active.get(input.id)`.
     - If `active`:
       - If `!active.canCancel()` (already `settled` or `stopReason === 'timeout'`), do not set `cancelling`; return `resultOf(entries[input.id])`.
       - Otherwise set `entries[input.id].cancelling = true`, call `active.beginCancel()`, and return `resultOf(entries[input.id])` (`{ state: 'running', cancelling: true }`).
     - If `!active` (pre-spawn window or during `recover()` cleanup after restart):
       - Set `entries[input.id].cancelling = true` and return `resultOf(entries[input.id])` (`{ state: 'running', cancelling: true }`).
   - Otherwise check `const remembered = finished.find(item => item.id === input.id)`:
     - If found, return `{ ...remembered }` without `id` (idempotent terminal reconciliation).
   - Otherwise throw HTTP 409 (`unknown command request`).

4. **Restart recovery (`recover(id, pgid)` in `machine/lib/commands.js`)**:
   - Run `await this.cleanup(pgid)`.
   - Then inside `await this.change((entries, finished) => { ... })`:
     - If `!entries[id] || entries[id].state !== 'running'`, return.
     - Read the current `entries[id].cancelling` under the lock:
       - If truthy: `result = { state: 'cancelled' }` (intentionally omit `output` and `truncated` so the hub retains any live output already delivered before restart).
       - Else: `result = { state: 'failed', reason: 'the machine service restarted while it ran' }`.
     - `delete entries[id].cancelling`, `Object.assign(entries[id], result)`, push `{ id, state: result.state, ...(result.reason ? { reason: result.reason } : {}) }` to `finished` (bounded to 500).
   - `this.active.delete(id)`.

5. **Live ticks (`tick()` in `machine/lib/commands.js`)**:
   - No special terminal-tick change needed: `tick()` already delivers any non-`running`, unacked entry (including `state: 'cancelled'`) to `/api/machine/command-outcome` with `delivery_id = sha256(id + ':' + entry.state)` and deletes the entry on 2xx or 409.
   - For `running` live-output ticks, include `...(entry.cancelling ? { cancelling: true } : {})` in the payload.

6. **Service route (`machine/service.js`)**:
   - Add `POST /v1/commands/cancel` next to `/v1/commands/start` and `/v1/commands/decline`, authorized with `await this.authorize(request, 'hub')`, returning `send(response, 200, await this.commands.cancel(await bodyOf(request)))`.

7. **Targeted validation**:
   - `node --test machine/test/commands.test.js`

### 2. Hub state machine, machine client, and press route (`viewer/app/cards.js`, `viewer/app/machine-client.js`, `viewer/app/threads.js`)

1. **Command state machine (`viewer/app/cards.js`)**:
   - Add `cancelled: 3` to `COMMAND_RANK` and `'cancelled'` to `COMMAND_TERMINAL_STATES`.
   - In `validCommandStatus(body, { allowDeclined = false } = {})`:
     - Allow `'cancelled'` in both machine-outcome and press-response allowlists (`['running', 'ran', 'failed', 'cancelled']`, plus `'declined'` when `allowDeclined` is true).
     - Allow optional `cancelling` boolean (`optional(body.cancelling, v => typeof v === 'boolean')`).
   - In `applyCommandState(hub, thread, cardId, status)`:
     - When `status?.state === 'running'`:
       - If `status.cancelling === true && !card.cancelling`, set `card.cancelling = true; changed = true;`. Never clear `card.cancelling` back to false on a `running` update.
     - When `COMMAND_TERMINAL_STATES.has(status?.state)` and `currentRank < COMMAND_RANK[status.state]`:
       - `delete card.cancelling;`
       - For `'cancelled'`: apply `output` (via `terminalSafe`) and `truncated` when provided (if omitted, as in restart recovery, leave existing `card.output` and `card.truncated` untouched).
       - Lead notification message when `lead && !thread.archived`:
         - `cancelled: \`cancelled${card.output ? \`\\n${card.output}\` : ''}\`` → enqueued as `[card ${card.id}] cancelled` (with `\n<output>` when non-empty).

2. **Machine client (`viewer/app/machine-client.js`)**:
   - Add `commandCancel(machineName, body)` mirroring `commandDecline`, posting to `/v1/commands/cancel` with the same `commandStartTimeout || 10_000` limit and `machineAnswer` / `status` error metadata on non-200 replies.

3. **Press handling (`viewer/app/threads.js`)**:
   - In `pressCommand(hub, thread, card, input)`:
     - Allow `'stop'` in the action allowlist: `['run', 'decline', 'talk', 'stop']`.
     - Handle `input.action === 'stop'` before the `waiting`/`starting` guard:
       - If `card.state !== 'running'`, throw `appError(409, 'this command is not running')`.
       - Call `status = await hub.client.commandCancel(thread.machine, { id: card.id, thread_id: thread.id })` and validate with `validCommandStatus(status, { allowDeclined: true })`.
       - On transport error, timeout, non-200 machine reply, or invalid response: throw `appError(502, \`Couldn't reach ${thread.machine} to stop the command: ${detail}. Try again.\`)` without mutating `card.state` or `card.cancelling`.
       - On success: `await applyCommandState(hub, thread, card.id, status)` and return `{ queued: false, state: card.state, ...(card.cancelling ? { cancelling: true } : {}) }`.
     - Existing `press()` checks (`thread.archived` → 409, `by === 'assistant'` → 403) continue to run before `pressCommand()`, so archived threads and the assistant cannot press Stop.
     - Archive guard (`viewer/app/threads.js` / `viewer/app/hub.js`) requires no change: while `state === 'running'` (including `cancelling: true`), archiving stays refused; once `state === 'cancelled'`, archiving is allowed.

4. **Targeted validation**:
   - `node --test viewer/test/app-command-card.test.js`

### 3. Thread page UI (`viewer/pages/thread.js`)

1. **Running state rendering (`viewer/pages/thread.js`)**:
   - In `case 'command'`, `else if (state === 'running')`:
     - Compute `const sending = commandSending[card.id];` and `const stopping = Boolean(card.cancelling) || sending === 'stop';` and `const closed = stopping || Boolean(sending) || thread().archived;`.
     - Render `<p class="sudo-outcome">` with text `stopping ? 'Stopping…' : 'Running…'`.
     - Render `<div class="actions">` directly below the status line containing one danger button:
       `button(stopping ? 'Stopping…' : 'Stop', 'danger', () => commandPress(live(card), 'stop'), closed)`.
       (One tap — no second confirmation prompt.)
     - Render existing live output `<pre class="sudo-output">` and `<p class="dim sudo-cut">Output cut</p>` below `.actions`.
2. **Terminal `cancelled` rendering (`viewer/pages/thread.js`)**:
   - In the terminal `else` branch of `case 'command'`:
     - Add `else if (state === 'cancelled') { result.appendChild(el('p', 'sudo-outcome', 'Cancelled')); }`.
     - Existing lines render `card.output` and `card.truncated` for any terminal state other than `declined` and `expired`, so `cancelled` shows any partial output and `Output cut` when truncated.
3. **Press error refresh (`commandPress` in `viewer/pages/thread.js`)**:
   - In the `catch` block of `commandPress`, include `'stop'` alongside `'run'` and `'decline'`: `if (action === 'run' || action === 'decline' || action === 'stop') refreshed = await poll(true);` so a 409 when the command just finished immediately updates the card to its terminal state.

4. **Targeted validation**:
   - `npm --prefix viewer run test:browser -- test/app-command-card.spec.js`

### 4. Protocol rules and user guide (`protocol/app/cards-lead.md`, `protocol/app/lead.md`, `protocol/app/cards.md`, `docs/guide/sudo.md`, `docs/guide/README.md`)

1. **`protocol/app/cards-lead.md`**:
   - Under `### command`: add `cancelled` (with any partial output) to the states list, note that a running card shows a one-tap **Stop** button (sending `SIGTERM`, then `SIGKILL` after a grace period, to the command's process group), and add `[card <id>] cancelled` followed by any output to the outcomes that reach the lead.
2. **`protocol/app/lead.md`**:
   - Under `## Asking the user to run an ordinary command`: add `[card <id>] cancelled` (with any output) to the outcomes the lead acts on.
3. **`protocol/app/cards.md`**:
   - In the press forms list for `command` cards: add `[card <id>] cancelled` (followed by any output).
4. **`docs/guide/sudo.md` and `docs/guide/README.md`**:
   - Update `### What can I do with a Run a command card?` in `docs/guide/sudo.md` to explain the one-tap **Stop** button on running cards and the **Cancelled** state with any partial output, and update every `Source:` line reference in `docs/guide/sudo.md` that shifted due to edits in this change.
   - Check `docs/guide/README.md` and update if the command-card index description needs to mention stopping a running command.

### 5. Automated tests

1. **`machine/test/commands.test.js`**:
   - One-tap cancel stops a running command and its child process group (`SIGTERM` → grace → `SIGKILL`), preserves partial output and `truncated`, and finishes with `state: 'cancelled'`.
   - Command that catches `SIGTERM` and exits 0 after Stop still finishes as `state: 'cancelled'`.
   - Stop vs. timeout first-wins: Stop accepted before timeout clears the timeout timer and finishes `cancelled`; timeout firing before Stop prevents `cancel()` from setting `cancelling: true` and finishes `failed` (timed out).
   - Machine-service restart recovery:
     - Restart after Stop persisted `cancelling: true` finishes `cancelled` (omitting `output`).
     - Stop arriving during `recover()` cleanup updates persisted `cancelling: true` and finishes `cancelled` instead of `failed`.
     - Restart after timeout won (no `cancelling: true`) does not finish `cancelled`.
   - Pre-spawn cancel / idempotent cancel on already-finished command / wrong `thread_id` (409) / unknown `id` (409).
2. **`viewer/test/app-command-card.test.js`**:
   - `POST /cards/:id/press` with `{ action: 'stop' }` on a `running` card relays to `/v1/commands/cancel`, sets `cancelling: true`, and keeps archiving blocked until terminal.
   - Machine failure/timeout on Stop returns 502 and leaves `cancelling` unset so Stop can be retried.
   - Non-running card rejects `stop` with 409 `this command is not running`; assistant is rejected with 403; archived thread is rejected with 409.
   - Terminal `cancelled` outcome clears `cancelling`, saves terminal-safe partial output (and preserves existing live output when `output` is omitted, as on restart recovery), notifies the lead with `[card <id>] cancelled` (and `\n<output>` when non-empty), suppresses duplicate/later terminal outcomes, and unblocks archiving.
   - Immediate terminal reconciliation when `/v1/commands/cancel` returns an already-finished state (`ran`/`failed`/`cancelled`).
3. **`viewer/test/app-command-card.spec.js`** (runs in both Chromium and Firefox via `viewer/test/firefox-specs.js`):
   - Running card shows one-tap **Stop** button (no second confirmation), transitions to `Stopping…` with disabled button across live-poll redraws while keeping live output visible and scrollable, and settles to `Cancelled` with partial output (and `Output cut` when truncated).
   - Failed Stop request shows the error on the card and re-enables **Stop** for retry.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: IDEA.md confirmed in `thorough` mode; PLAN.md created with no open questions or overlapping active threads; moving to silent review (Round 1).

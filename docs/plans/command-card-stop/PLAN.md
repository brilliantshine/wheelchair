---
slug: command-card-stop
status: done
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
| 5 | Use a single first-wins `stopReason` (`null \| 'timeout' \| 'cancelled'`) in the machine runner and persist `entries[id].cancelling = true` only when Stop wins; on restart, `recover()` reads the current persisted `cancelling` flag under the lock after cleanup. | Eliminates stop-vs-timeout and restart-during-grace races identified in `docs/plans/command-card-solid/PLAN.md` Rounds 1–3. Omitting `output` on restart-recovered `cancelled` preserves any partial live output already delivered to the hub. | defaulted |
| 6 | Notify the lead with `[card <id>] cancelled`, or `[card <id>] cancelled\n<output>` when partial output exists (terminal-safe). | Matches existing `ran` and `run failed` lead message formatting and `IDEA.md`. | defaulted |
| 7 | Accept `action: 'stop'` in `pressCommand` only when `card.state === 'running'` (else 409 `this command is not running`), behind the existing archive (409) and assistant (403) guards. | Consistent with existing command-card press validation and ordering. | defaulted |
| 8 | Keep Stop scoped to the detached shell's process group (`process.kill(-pgid, ...)`), matching the stub and existing command-card contract (`protocol/app/cards-lead.md:338`). | Processes that explicitly detach into a new session/process group are outside the process group boundary already documented for command cards. | review-round-1 |
| 9 | Strip partial output from the chat transcript bubble for `cancelled` in `connectors/hub-common.js` (`cardBubble`), matching `ran:` and `run failed:`, while delivering the full message to the lead. | Prevents up to 64 KiB of partial output from spilling into the chat bubble outside the card's scrollable output box. | review-round-1 |
| 10 | Return HTTP 409 `this command is already finishing` from machine `cancel()` when a natural exit or timeout has already won (`!active.canCancel()`), and pass machine 409 responses through in `pressCommand` instead of wrapping them as 502. | Gives Collin plain feedback when Stop arrives during an already-won timeout or exit grace period instead of silently re-enabling Stop or claiming the machine was unreachable. | review-round-1 |
| 11 | Send only one `SIGTERM` per live Stop or timeout by passing `{ signalFirst: false }` to `cleanup()` in `finalize()` when `stopReason !== null`; independently deliver `cancelling: true` on `tick()` even when output bytes have not grown or during `recover()`. | Avoids delivering a second `SIGTERM` to a child shutting down after the shell exits, and keeps other tabs/reloaded pages showing `Stopping…` if the Stop HTTP reply was lost on a silent command. | review-round-1 |

## Spec

```mermaid
flowchart TD
  A[User taps Stop on a running command card] --> B[Hub checks thread open, not assistant, card running]
  B -- invalid --> C[403 or 409 back to page]
  B -- valid --> D[Hub asks machine to cancel command]
  D -- unreachable or error --> E[502 back to page; Stop stays enabled for retry]
  D -- timeout or exit already won --> F[409 already finishing; page polls and clears error once settled]
  D -- stop accepted --> G[Machine persists cancelling and sends SIGTERM to process group]
  G --> H[Card shows Stopping with disabled button while live output continues]
  H --> I{Process group exits within 10 s grace?}
  I -- yes --> J[Machine records Cancelled with partial output]
  I -- no --> K[Machine sends SIGKILL to process group]
  K --> J
  J --> L[Hub marks card Cancelled, strips output from chat bubble, notifies lead]
```

### Non-goals
- No Stop button on root `sudo` cards.
- No pause/resume or interactive stdin for running commands.
- No tracking or killing of processes that explicitly detach into a separate process group/session (e.g., `setsid`) outside the command's own process group (`-pgid`).
- No changes to the 10-minute command timeout, 64 KiB output cap (32 KiB head + 32 KiB tail), waiting-card expiry, or `starting`-state recovery.

### 1. Machine runner (`machine/lib/commands.js`) and service route (`machine/service.js`)

1. **`resultOf(entry)` (`machine/lib/commands.js`)**:
   - Include `'cancelling'` in the projected keys (`['state', 'exit_code', 'output', 'truncated', 'reason', 'cancelling']`) so a running entry with `cancelling: true` reports `{ state: 'running', cancelling: true }`.
   - Delete `entry.cancelling` in `finish()` and `recover()` when transitioning to any terminal state so terminal entries never carry `cancelling`.
   - Maintain an in-memory `this.cancellingSent = new Set()` (cleared for `id` in `finish()` and `recover()`).

2. **Process-group boundary and single `SIGTERM` in `cleanup()` (`machine/lib/commands.js`)**:
   - Stop targets the detached shell's process group (`signalGroup(pgid, ...)`, i.e., `process.kill(-pgid, ...)`), matching the existing command runner contract (`protocol/app/cards-lead.md:338`).
   - Update `cleanup(pgid, killAt = Date.now() + this.grace, { signalFirst = true } = {})`:
     - If `signalFirst`: `if (!signalGroup(pgid, 'SIGTERM')) return;`
     - Else: `if (!signalGroup(pgid, 0)) return;` (already signaled by `beginCancel()` or timeout; do not send a second `SIGTERM`).
     - Wait `await delay(Math.max(0, killAt - Date.now()))`, then `if (signalGroup(pgid, 0)) signalGroup(pgid, 'SIGKILL')`.

3. **First-wins `stopReason` in `run(input)` (`machine/lib/commands.js`)**:
   - Track `let stopReason = null;` (values: `null`, `'timeout'`, `'cancelled'`) alongside `let settled = false;`, `let killTimer = null;`, `let killAt;`.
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
     - `await this.cleanup(child.pid, killAt, { signalFirst: stopReason === null });`
     - `await Promise.race([closed, delay(this.drain)]);`
     - `child.stdout.destroy();`
     - Compute `result`:
       - `error` → `{ state: 'failed', reason: error.message }`
       - `stopReason === 'cancelled'` → `{ state: 'cancelled', output, truncated: total > first.length + last.length }`
       - `stopReason === 'timeout'` → `{ state: 'failed', reason: 'timed out after 10 minutes', output, truncated: total > first.length + last.length }`
       - otherwise → `{ state: 'ran', exit_code: code === null ? 128 + (os.constants.signals[signal] || 0) : code, output, truncated: total > first.length + last.length }`
     - `await this.finish(input.id, result);`
   - Persist `pgid` after `spawn()` as today (`await this.change(entries => { if (entries[input.id]?.state === 'running') entries[input.id].pgid = child.pid || null; });`). Because `run()` executes synchronously up to `spawn()` and `this.active.set(...)`, no pre-spawn cancel window exists.

4. **`cancel(input)` (`machine/lib/commands.js`)**:
   - Serialized via `this.change(async (entries, finished) => { ... })`.
   - Validate `typeof input?.id === 'string' && input.id.length > 0 && typeof input?.thread_id === 'string' && input.thread_id.length > 0`; else throw HTTP 400 (`invalid command cancel request`).
   - If `Object.hasOwn(entries, input.id)`:
     - If `entries[input.id].thread_id !== input.thread_id`, throw HTTP 409 (`command belongs to another thread`).
     - If `entries[input.id].state !== 'running'`, return `resultOf(entries[input.id])` (idempotent terminal reconciliation).
     - Look up `const active = this.active.get(input.id)`.
     - If `active`:
       - If `!active.canCancel()` (already `settled` or `stopReason === 'timeout'`), do not set `cancelling`; throw HTTP 409 (`this command is already finishing`).
       - Otherwise set `entries[input.id].cancelling = true`, call `active.beginCancel()`, and return `resultOf(entries[input.id])` (`{ state: 'running', cancelling: true }`).
     - If `!active` (during `recover()` cleanup after restart):
       - Set `entries[input.id].cancelling = true` and return `resultOf(entries[input.id])` (`{ state: 'running', cancelling: true }`).
   - Otherwise check `const remembered = finished.find(item => item.id === input.id)`:
     - If found, return `{ ...remembered }` without `id` (idempotent terminal reconciliation; `finished` does not store `thread_id`, matching `decline()`).
   - Otherwise throw HTTP 409 (`unknown command request`).

5. **Restart recovery (`recover(id, pgid)` in `machine/lib/commands.js`)**:
   - Run `await this.cleanup(pgid)`.
   - Then inside `await this.change((entries, finished) => { ... })`:
     - If `!entries[id] || entries[id].state !== 'running'`, return.
     - Read the current `entries[id].cancelling` under the lock:
       - If truthy: `result = { state: 'cancelled' }` (intentionally omit `output` and `truncated` so the hub retains any live output already delivered before restart).
       - Else: `result = { state: 'failed', reason: 'the machine service restarted while it ran' }`.
     - `delete entries[id].cancelling`, `Object.assign(entries[id], result)`, push `{ id, state: result.state, ...(result.reason ? { reason: result.reason } : {}) }` to `finished` (bounded to 500).
   - `this.active.delete(id); this.cancellingSent.delete(id);`.

6. **Live ticks (`tick()` in `machine/lib/commands.js`)**:
   - Terminal entries (`entry.state !== 'running'`, `!entry.acked`): unchanged — already delivers `state: 'cancelled'` with `delivery_id = sha256(id + ':' + entry.state)` and removes the entry on 2xx or 409.
   - Running entries (`entry.state === 'running'`):
     - Let `active = this.active.get(id)` and `needsCancelling = Boolean(entry.cancelling && !this.cancellingSent.has(id))`.
     - If `active`:
       - Compute `snap = active.snapshot()`.
       - Send a running tick when `snap.bytes > active.lastSentBytes || needsCancelling`, with payload `{ id, thread_id: entry.thread_id, state: 'running', output: snap.output, truncated: snap.truncated, ...(entry.cancelling ? { cancelling: true } : {}), delivery_id: \`${id}:running:${snap.bytes}${entry.cancelling ? ':cancelling' : ''}\` }`.
       - On 2xx: if `this.active.get(id) === active`, update `active.lastSentBytes = snap.bytes`; and if `entry.cancelling && this.entries[id]?.state === 'running' && this.entries[id]?.cancelling`, add `this.cancellingSent.add(id)`.
     - Else if `needsCancelling` (during `recover()` cleanup when `!active`):
       - Send `{ id, thread_id: entry.thread_id, state: 'running', cancelling: true, delivery_id: \`${id}:running:cancelling\` }` (omitting `output`/`truncated`).
       - On 2xx: if `this.entries[id]?.state === 'running' && this.entries[id]?.cancelling`, add `this.cancellingSent.add(id)`.

7. **Service route (`machine/service.js`)**:
   - Add `POST /v1/commands/cancel` next to `/v1/commands/start` and `/v1/commands/decline`, authorized with `await this.authorize(request, 'hub')`, returning `send(response, 200, await this.commands.cancel(await bodyOf(request)))`.

8. **Targeted validation**:
   - `node --test machine/test/commands.test.js`

### 2. Hub state machine, transcript bubble, machine client, and press route (`viewer/app/cards.js`, `connectors/hub-common.js`, `viewer/app/machine-client.js`, `viewer/app/threads.js`)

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

2. **Transcript bubble formatting (`connectors/hub-common.js`)**:
   - Update `cardBubble(text)` (`connectors/hub-common.js:27`) so `cancelled` strips any trailing partial output to the first line, matching `ran:` and `run failed:`:
     `if (/^(?:(?:sudo )?ran:|run failed:|cancelled(?:\n|$))/.test(match[1])) return match[1].split('\n', 1)[0];`
   - The lead still receives the full `[card <id>] cancelled\n<output>` message, while the chat transcript bubble shows only `cancelled`.

3. **Machine client (`viewer/app/machine-client.js`)**:
   - Add `commandCancel(machineName, body)` mirroring `commandDecline`, posting to `/v1/commands/cancel` with the same `commandStartTimeout || 10_000` limit and `machineAnswer` / `status` error metadata on non-200 replies.

4. **Press handling (`viewer/app/threads.js`)**:
   - In `pressCommand(hub, thread, card, input)`:
     - Allow `'stop'` in the action allowlist: `['run', 'decline', 'talk', 'stop']`.
     - Handle `input.action === 'stop'` before the `waiting`/`starting` guard:
       - If `card.state !== 'running'`, throw `appError(409, 'this command is not running')`.
       - Call `status = await hub.client.commandCancel(thread.machine, { id: card.id, thread_id: thread.id })` and validate with `validCommandStatus(status, { allowDeclined: true })`.
       - On error:
         - If `error.machineAnswer && error.status === 409`: throw `appError(409, error.message || 'this command is already finishing')` without mutating `card.state` or `card.cancelling`.
         - Otherwise (transport error, timeout, other non-200 machine reply, or invalid response): throw `appError(502, \`Couldn't reach ${thread.machine} to stop the command: ${detail}. Try again.\`)` without mutating `card.state` or `card.cancelling`.
       - On success: `await applyCommandState(hub, thread, card.id, status)` and return `{ queued: false, state: card.state, ...(card.cancelling ? { cancelling: true } : {}) }`.
     - Existing `press()` checks (`thread.archived` → 409, `by === 'assistant'` → 403) continue to run before `pressCommand()`, so archived threads and the assistant cannot press Stop.
     - Archive guard (`viewer/app/threads.js` / `viewer/app/hub.js`) requires no change: while `state === 'running'` (including `cancelling: true`), archiving stays refused; once `state === 'cancelled'`, archiving is allowed.

5. **Targeted validation**:
   - `node --test viewer/test/app-command-card.test.js`

### 3. Thread page UI (`viewer/pages/thread.js`)

1. **Running state rendering and focus preservation (`viewer/pages/thread.js`)**:
   - In `case 'command'`, `else if (state === 'running')`:
     - Compute `const sending = commandSending[card.id];`, `const stopping = Boolean(card.cancelling) || sending === 'stop' || sending === 'refreshing-stop';`, and `const closed = stopping || Boolean(sending) || thread().archived;`.
     - Render `<p class="sudo-outcome">` with text `stopping ? 'Stopping…' : 'Running…'`.
     - Render `<div class="actions">` directly below the status line containing one danger button:
       `button(stopping ? 'Stopping…' : 'Stop', 'danger', () => commandPress(live(card), 'stop'), closed)`.
       (One tap — no second confirmation prompt.)
     - Render existing live output `<pre class="sudo-output">` and `<p class="dim sudo-cut">Output cut</p>` below `.actions`.
   - In `reconcile()` (`viewer/pages/thread.js:1015-1038`): when replacing a `command` card node whose `.actions button` currently has keyboard focus (`document.activeElement`), restore focus to the replacement `.actions button` if it is still present and enabled (`!btn.disabled`), so live-output redraws do not drop keyboard focus from the **Stop** button.
2. **Terminal `cancelled` rendering (`viewer/pages/thread.js`)**:
   - In the terminal `else` branch of `case 'command'`:
     - Add `else if (state === 'cancelled') { result.appendChild(el('p', 'sudo-outcome', 'Cancelled')); }`.
     - Existing lines render `card.output` and `card.truncated` for any terminal state other than `declined` and `expired`, so `cancelled` shows any partial output and `Output cut` when truncated.
3. **Press error, refresh, and retry handling (`commandPress` and `poll` in `viewer/pages/thread.js`)**:
   - In `commandPress`:
     - On a successful `stop` press where the follow-up `poll(true)` fails (`!refreshed`), set `commandSending[card.id] = 'refreshing-stop'` (not `'refreshing'`) so the card stays in `Stopping…` with a disabled button until a later poll reconciles it.
     - In the `catch` block, include `'stop'` in the refresh poll: `if (action === 'run' || action === 'decline' || action === 'stop') refreshed = await poll(true);`.
     - For a failed `stop` press, always clear `delete commandSending[card.id]` (even if `poll(true)` also failed), so **Stop** stays re-enabled for retry.
   - In `poll()` (`viewer/pages/thread.js:2298`):
     - Clear `commandSending[k]` when its value is `'refreshing'` or `'refreshing-stop'`.
     - For every `command` card in `out.cards` whose state is terminal (`!['waiting', 'starting', 'running'].includes(c.state)`), delete `cardErrors[c.id]` so a 409 error from kill grace never lingers once a subsequent poll observes `Ran`, `Failed`, or `Cancelled`.

4. **Targeted validation**:
   - `npm --prefix viewer run test:browser -- test/app-command-card.spec.js`

### 4. Protocol rules, API docs, and user guide (`protocol/app/cards-lead.md`, `protocol/app/lead.md`, `protocol/app/cards.md`, `viewer/app/API.md`, `machine/API.md`, `docs/guide/*.md`)

1. **`protocol/app/cards-lead.md`**:
   - Under `### command`: add `cancelled` (with any partial output) to the states list, note that a running card shows a one-tap **Stop** button (sending `SIGTERM`, then `SIGKILL` after a grace period, to the command's process group), and add `[card <id>] cancelled` followed by any output to the outcomes that reach the lead.
   - Under `### retract` (`protocol/app/cards-lead.md:439-441`): update the command press-order sentence so it states that `run`/`decline`/`talk` check `waiting` or `starting` (409 `this command is no longer waiting`) while `stop` checks `running` (409 `this command is not running`), before the withdrawn 422 fallback.
2. **`protocol/app/lead.md`**:
   - Under `## Asking the user to run an ordinary command` (`protocol/app/lead.md:1014`): add `[card <id>] cancelled` (with any partial output) to the outcomes the lead acts on, and state that it means the user stopped the command (do not treat it as a crash or immediately re-post the same command without checking with the user).
3. **`protocol/app/cards.md`**:
   - In the press forms list for `command` cards (`protocol/app/cards.md:251`): add `[card <id>] cancelled` (followed by any output).
4. **`viewer/app/API.md` and `machine/API.md`**:
   - Update the `POST /threads/:id/cards/:cardId/press` row (`viewer/app/API.md:23`) to document `stop` on `command` cards checking `running` (409 `this command is not running`; 409 `this command is already finishing` if the machine already entered timeout/exit cleanup) alongside `run`/`decline`/`talk` checking `waiting` or `starting`.
   - Document `POST /v1/commands/cancel` in `machine/API.md` (hub caller): request fields `{ id, thread_id }`, running acknowledgement (`200 { state: 'running', cancelling: true }`), idempotent terminal reconciliation (`200` with the recorded terminal state), `400` on invalid body, and `409` responses (`command belongs to another thread`, `this command is already finishing`, `unknown command request`).
5. **`docs/guide/sudo.md`, `docs/guide/README.md`, and `docs/guide/*.md` `Source:` sweep**:
   - Update `### What can I do with a Run a command card?` in `docs/guide/sudo.md` to explain the one-tap **Stop** button on running cards and the **Cancelled** state with any partial output.
   - No new index entry is needed in `docs/guide/README.md` because the existing "What can I do with a Run a command card?" entry already covers it.
   - Sweep **all** `docs/guide/*.md` files for any `Source:` line references pointing into files edited by this change (`protocol/app/lead.md`, `protocol/app/cards.md`, `protocol/app/cards-lead.md`, `viewer/pages/thread.js`, `viewer/app/threads.js`, `viewer/app/cards.js`, `machine/lib/commands.js`, etc.) and update every shifted line number (including `docs/guide/sudo.md`, `docs/guide/asides-diagrams-mockups.md`, `docs/guide/threads.md`, `docs/guide/stubs.md`, and any others).

### 5. Automated tests

1. **`machine/test/commands.test.js`**:
   - One-tap cancel stops a running command and its child process group (`SIGTERM` → grace → `SIGKILL`), sends `SIGTERM` only once during live cleanup, preserves partial output and `truncated`, and finishes with `state: 'cancelled'`.
   - Command that catches `SIGTERM` and exits 0 after Stop still finishes as `state: 'cancelled'`.
   - Stop vs. timeout first-wins: Stop accepted before timeout clears the timeout timer and finishes `cancelled`; timeout firing before Stop causes `cancel()` to throw 409 `this command is already finishing` without setting `cancelling: true` and finishes `failed` (timed out).
   - Silent cancelling command (no new output bytes) delivers `running` with `cancelling: true` on `tick()`, covering a lost Stop HTTP reply.
   - Machine-service restart recovery:
     - Restart after Stop persisted `cancelling: true` finishes `cancelled` (omitting `output`) and delivers `cancelling: true` on `tick()` during cleanup if needed.
     - Stop arriving during `recover()` cleanup updates persisted `cancelling: true` and finishes `cancelled` instead of `failed`.
   - Idempotent cancel on already-finished command (both in `entries` and in `finished`), wrong `thread_id` on live entry (409), and unknown `id` (409).
2. **`viewer/test/app-command-card.test.js`**:
   - `POST /cards/:id/press` with `{ action: 'stop' }` on a `running` card relays to `/v1/commands/cancel`, sets `cancelling: true`, and keeps archiving blocked until terminal.
   - Machine 409 (`this command is already finishing`) passes through as 409 without setting `cancelling`; transport/5xx failure returns 502 and leaves `cancelling` unset so Stop can be retried.
   - Non-running card rejects `stop` with 409 `this command is not running`; assistant is rejected with 403; archived thread is rejected with 409.
   - Terminal `cancelled` outcome clears `cancelling`, saves terminal-safe partial output (and preserves existing live output when `output` is omitted, as on restart recovery), notifies the lead with `[card <id>] cancelled` (and `\n<output>` when non-empty), suppresses duplicate/later terminal outcomes, and unblocks archiving.
   - `cardBubble` (from `connectors/hub-common.js`) strips partial output from `[card <id>] cancelled\n<output>` so chat bubbles show only `cancelled`.
   - Immediate terminal reconciliation when `/v1/commands/cancel` returns an already-finished state (`ran`/`failed`/`cancelled`).
3. **`viewer/test/app-command-card.spec.js`** (runs in both Chromium and Firefox via `viewer/test/firefox-specs.js`):
   - Update the existing assertion at `viewer/test/app-command-card.spec.js:293` so the `running` card expects 1 button (`Stop`) while terminal cards (`ran`, `declined`, `expired`, `failed`, `cancelled`) still expect 0 buttons.
   - Running card shows one-tap **Stop** button above live output (no second confirmation), transitions to `Stopping…` with disabled button across live-poll redraws while keeping live output visible and scrollable, and settles to `Cancelled` with partial output (and `Output cut` when truncated).
   - Failed Stop request shows the error on the card and re-enables **Stop** for retry (even if refresh fails); a 409 Stop whose immediate refresh still reports `running` clears the stale error when a subsequent poll observes a terminal state (`ran`/`failed`/`cancelled`); a successful Stop whose immediate refresh fails keeps `Stopping…` until a later poll reconciles it; live-output redraws preserve keyboard focus on the enabled **Stop** button.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Processes that explicitly detach into a separate process group/session (e.g., `setsid`) survive `-pgid` signalling. | Matches the stub's process-group scope and the existing command-card contract (`protocol/app/cards-lead.md:338`). | review-round-1 |
| Service crash in the sub-millisecond window between sending `SIGTERM` and completing the `atomicWrite` rename for `cancelling: true` can report `failed` on restart recovery. | Rare path (`realism.md`): requires a service crash inside a sub-millisecond window mid-operation. | review-round-1 |
| Service restart during 10-minute timeout's 10-second kill grace followed by a user Stop press during restart recovery can finish as `cancelled` instead of `failed`. | Rare path (`realism.md`): requires three unlikely events together (10-minute timeout, service restart during 10 s grace, and Stop during restart cleanup). | review-round-1 |
| Service crash in the sub-millisecond window after `spawn()` and before `pgid` is persisted leaves recovery with no `pgid` to signal. | Rare path (`realism.md`) and pre-existing behavior (`machine/lib/commands.js:109,129`). | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Spec §4.4 only fixed shifted `Source:` refs in `docs/guide/sudo.md`, missing other `docs/guide/*.md` files citing `protocol/app/lead.md` / `viewer/pages/thread.js` (`CONTRIBUTING.md:43`). | upheld | Updated §4.5 to require sweeping all `docs/guide/*.md` `Source:` references into edited files. |
| intent | minor | Stop after timeout/exit already won returned 200 `{ state: 'running' }` with no `cancelling`, re-enabling Stop with no feedback. | upheld | `cancel()` now throws 409 `this command is already finishing` when `!active.canCancel()`, and `pressCommand` passes machine 409 through (§1.4, §2.4, D10). |
| intent | minor | Pre-spawn cancel check in `run()` is dead code because `run()` is synchronous through `spawn()` and `active.set()`. | upheld | Cut dead pre-spawn check and contrived test from §1.3 and §5.1. |
| intent | minor | §4.2 did not tell the lead what to do on `[card <id>] cancelled` (not a crash; don't immediately re-post). | upheld | Updated §4.2 to add lead guidance in `protocol/app/lead.md`. |
| intent | minor | §4.4 left `docs/guide/README.md` update conditional. | upheld | Clarified in §4.5 that the existing `README.md` entry already covers it. |
| mechanics | blocking | Existing browser test `viewer/test/app-command-card.spec.js:293` asserts 0 buttons on `running` card. | upheld | Added explicit update to `viewer/test/app-command-card.spec.js:293` in §5.3 (1 button on `running`, 0 on terminal). |
| mechanics | blocking | `IDEA.md:21` says "every child process" while Spec only signals `-pgid`. | upheld | Explicitly defined the `-pgid` process-group boundary in Non-goals, §1.2, D8, and Accepted Risks, matching the stub and `protocol/app/cards-lead.md:338`. |
| mechanics | major | `connectors/hub-common.js:27` `cardBubble` does not strip output from `cancelled`, spilling up to 64 KiB into the chat bubble. | upheld | Added `connectors/hub-common.js` update in §2.2, D9, and test in §5.2. |
| mechanics | minor | Lost Stop reply leaves other tabs/reloads without `Stopping…` on silent commands or during `recover()`. | upheld | Added `cancellingSent` tracking in `tick()` (§1.1, §1.6, D11) and silent-command test in §5.1. |
| mechanics | minor | `beginCancel()` + `finalize()` `cleanup()` delivers `SIGTERM` twice to remaining children. | upheld | Added `{ signalFirst }` option to `cleanup()`, passed `false` when `stopReason !== null` (§1.2, §1.3, D11). |
| mechanics | minor | Stale Stop error stays on terminal card after refresh, and failed refresh leaves `commandSending` stuck in `'refreshing'`. | upheld | Specified clearing `cardErrors` when refreshed card is terminal and always clearing `commandSending` on failed `stop` (§3.3, §5.3). |
| mechanics | major | Rare path: crash between `SIGTERM` and `atomicWrite` rename for `cancelling: true`. | accepted-risk | Recorded in Accepted Risks as rare path (`realism.md`). |
| mechanics | major | Rare path: restart during 10-minute timeout grace + Stop during restart recovery. | accepted-risk | Recorded in Accepted Risks as rare path (`realism.md`). |
| mechanics | minor | Rare path: crash between `spawn()` and `pgid` persistence. | accepted-risk | Recorded in Accepted Risks as rare path (`realism.md`). |
| mechanics | minor | `finished` entries omit `thread_id`, so wrong-thread check applies only to live `entries`. | upheld | Clarified in §1.4 and §5.1 that `thread_id` check applies to live `entries` (matching `decline()`). |
| mechanics | minor | `protocol/app/cards-lead.md:439` and `viewer/app/API.md:23` still say every command press checks `waiting`/`starting`. | upheld | Added updates to `protocol/app/cards-lead.md:439-441` and `viewer/app/API.md:23` in §4.1 and §4.4. |
| mechanics | minor | Guide index and `docs/guide/*.md` `Source:` sweep (`threads.md`, `stubs.md`, etc.). | upheld | Resolved with intent finding 1 & 5 in §4.5. |

### Round 2 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Defined `-pgid` process-group boundary explicitly in Non-goals, §1.2, D8, and Accepted Risks.
- Added `connectors/hub-common.js` `cardBubble` update (§2.2, D9) and test (§5.2) to strip partial output from chat bubbles for `cancelled`.
- Changed `!active.canCancel()` in machine `cancel()` to throw 409 `this command is already finishing` and passed machine 409s through in `pressCommand` (§1.4, §2.4, D10).
- Cut dead pre-spawn cancel check and test (§1.3, §5.1).
- Added `{ signalFirst }` to `cleanup()` so `SIGTERM` is sent once per live Stop/timeout (§1.2, §1.3, D11).
- Made `cancelling: true` independently deliverable on `tick()` for silent commands and during `recover()` (§1.1, §1.6, §5.1, D11).
- Clarified `thread_id` validation applies to live `entries` (§1.4, §5.1).
- Specified clearing stale `cardErrors` on terminal refresh and clearing `commandSending` on failed `stop` (§3.3, §5.3).
- Updated §5.3 to explicitly update the existing `viewer/test/app-command-card.spec.js:293` button count assertion.
- Expanded §4 to update `protocol/app/cards-lead.md:439-441`, `protocol/app/lead.md:1014` (lead guidance on `cancelled`), `viewer/app/API.md:23`, `docs/guide/README.md` clarification, and a full `docs/guide/*.md` `Source:` line-reference sweep.
- Recorded three rare-path findings from Round 1 in Accepted Risks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | 409 `"this command is already finishing"` error can linger on the terminal card when the immediate refresh still reports `running` and a later poll settles it. | upheld | Specified clearing `cardErrors[c.id]` in `poll()` whenever a command card is observed in a terminal state (§3.3, §5.3). |
| mechanics | minor | Same two-poll stale-error case after 409 during kill grace. | upheld | Resolved with intent finding above in §3.3 and added two-poll browser test in §5.3. |
| mechanics | minor | Successful Stop followed by failed refresh sets `commandSending` to `'refreshing'`, showing `Running…` with a disabled `Stop` button. | upheld | Used `'refreshing-stop'` on failed refresh after successful `stop`, included it in `stopping` and `poll()` cleanup (§3.1, §3.3, §5.3). |
| mechanics | minor | In-flight cancelling tick can reinsert an ID into `cancellingSent` after `finish()` or `recover()` clears it. | upheld | Guarded `cancellingSent.add(id)` on `this.entries[id]?.state === 'running' && this.entries[id]?.cancelling` (and `active.lastSentBytes` on `this.active.get(id) === active`) in §1.6. |
| mechanics | minor | Live-output redraw in `reconcile()` drops keyboard focus from the enabled Stop button. | upheld | Specified restoring focus to the replacement enabled `.actions button` on `command` card redraws in §3.1 and test in §5.3. |
| mechanics | minor | New authenticated `POST /v1/commands/cancel` route omitted from `machine/API.md`. | upheld | Added `machine/API.md` contract update in §4.4. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Machine runner cancel, first-wins stopReason, restart recovery, tick cancelling delivery, service route, and machine tests | `machine/lib/commands.js`, `machine/service.js`, `machine/test/commands.test.js` | standard / gpt-6.1-terra | `wc-9d65e94f0d28-worker` | `node --test machine/test/commands.test.js` | done |
| T2 | Hub command cancel state machine, transcript bubble, machine client, press route, and hub tests | `viewer/app/cards.js`, `connectors/hub-common.js`, `viewer/app/machine-client.js`, `viewer/app/threads.js`, `viewer/test/app-command-card.test.js` | standard (effort high: prior attempts hit guardrail on test fixture setup) / gpt-6.1-terra | `wc-9d65e94f0d28-worker-4` | `node --test viewer/test/app-command-card.test.js` | done |
| T3 | Thread page Stop button, Cancelled state, error/focus handling, and Chromium/Firefox browser tests | `viewer/pages/thread.js`, `viewer/test/app-command-card.spec.js` | standard / gpt-6.1-terra | `wc-9d65e94f0d28-worker-5` | `npm --prefix viewer run test:browser -- test/app-command-card.spec.js` | done |
| T4 | Protocol rules, API docs, user guide, and script-driven `docs/guide/*.md` `Source:` line-number sweep | `protocol/app/cards-lead.md`, `protocol/app/lead.md`, `protocol/app/cards.md`, `viewer/app/API.md`, `machine/API.md`, `docs/guide/` | standard / gpt-6.1-terra | `wc-9d65e94f0d28-worker-6` | `docs/guide/*.md` Source line verification script | done |

## Log

- 2026-12-02: IDEA.md confirmed in `thorough` mode; PLAN.md created with no open questions or overlapping active threads; moving to silent review (Round 1).
- 2026-12-02: Triaged Round 1 (14 counted findings resolved, 3 rare-path findings moved to Accepted Risks); starting Round 2.
- 2026-12-02: Triaged Round 2 — clean (6 minor findings upheld and resolved); added Spec Mermaid diagram and set `status: approved`.
- 2026-12-02 — Choice: T1, machine/test/commands.test.js: Use a shortened kill grace (40 ms) in the isolated HTTP service so the route test can await terminal completion within the test deadline.
- 2026-12-02 — T1 accepted (band: scout): machine runner cancel, first-wins stopReason, restart recovery, live cancelling delivery, POST /v1/commands/cancel route, and 41/41 passing tests in machine/test/commands.test.js.
- 2026-12-02 — T2 accepted (band: scout): hub command cancel state machine, cardBubble output stripping, machine-client commandCancel, pressCommand stop routing, and 42/42 passing tests in viewer/test/app-command-card.test.js.
- 2026-12-02 — T3 accepted (band: scout): thread page Stop/Stopping/Cancelled rendering, reconcile() focus preservation, commandPress/poll error and refresh recovery, and 46/46 passing Chromium+Firefox browser tests in viewer/test/app-command-card.spec.js.
- 2026-12-02 — Choice: T4, machine/API.md: Placed the POST /v1/commands/cancel row before POST /v1/archive because machine/API.md has no existing start/decline rows.
- 2026-12-02 — Choice: T4, docs/guide/*.md: For replaced blocks in the difflib Source remap, selected the most similar new line using difflib.SequenceMatcher while mapping equal blocks exactly.
- 2026-12-02 — T4 accepted (band: scout): protocol rules, viewer/machine API docs, docs/guide/sudo.md, and scripted difflib Source line-number remap across 7 docs/guide/*.md files.
- 2026-12-02: Build verified (cross-family verifier PASS with 0 gaps; pre-push full run passed with 3 pre-existing baseline viewer-browser failures confirmed on main); set `status: done`.

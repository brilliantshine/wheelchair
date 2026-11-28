---
slug: agy-stuck-working
status: ready-for-review
created: 2026-11-28
---

# Stop Antigravity sessions from getting stuck working

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all design questions settled.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is `thorough`. | Collin picked Thorough on the mode question. | user |
| 2 | Skip UI mockups. | This feature has no visible UI changes; it is machine-service and connector plumbing. | defaulted |
| 3 | Delete temporary tmux paste buffers on submit (`paste-buffer -d` plus cleanup on failure) and short-circuit `Enter` if `paste-buffer` fails. | Prevents leaking `wc-*` tmux buffers (already done for login codes at `machine/service.js:2296`) and avoids sending a stray Enter after a failed paste. | defaulted |
| 4 | Add a short settle pause (50 ms, configurable/zeroable in tests) between `paste-buffer -p` and `send-keys Enter`. | Reduces bracketed-paste vs Enter races in TUI CLIs without noticeable latency. | defaulted |
| 5 | Keep all Antigravity-specific detection in `connectors/agy/machine.js` behind optional connector members declared in `connectors/contract.js` and documented in `connectors/README.md`. | Required by `connectors/README.md` and enforced by `machine/test/name-guard.test.js` and `machine/test/connectors-contract.test.js`. | defaulted |
| 6 | Preserve `pending_initial` on `submit()` failure during readiness (`machine/service.js:1265`) instead of clearing it before submit succeeds. | Prevents losing the initial `[wc:role]` prompt if its submit fails and needs retry on the next readiness tick. | defaulted |
| 7 | Before `source_transcript` is bound (first `[wc:role]` submit), verify submit acceptance via the tmux pane leaving the idle prompt; once bound, check both transcript `USER_INPUT` growth past the pre-submit offset and pane state. | `agy` only binds `source_transcript` on the first `Stop` hook, so the first turn cannot use transcript offset yet. | defaulted |
| 8 | Verify and retry Antigravity submits inside `machine/service.js` `/submit`: after pasting + settle pause + Enter, poll for ~2–3s for acceptance (new `USER_INPUT` in transcript or pane leaving idle prompt). Re-send Enter if text is stuck in the input box, or re-paste + Enter if the box is empty and transcript did not advance (up to 2 retries). Return 503 if still unaccepted so the hub keeps the message queued for its 5s retry timer. | Collin picked "Verify and retry on submit" on Q1. | user |
| 9 | Auto-recover missed `Stop` hooks after ~20s continuously at the idle prompt (`? for shortcuts`, no `esc to cancel`, empty input box) with the bound transcript showing a `PLANNER_RESPONSE` after the last `USER_INPUT`, by emitting a synthetic `turn-ended` event through `hook()`. | Collin picked "Auto-recover after ~20s idle" on Q2. | user |
| 10 | Serialize `submit()` calls per session in `machine/service.js`, and skip idle-turn recovery while a submit is in progress (`_submitting`). | Prevents concurrent submits (e.g. Send now racing with queue delivery) from interleaving pastes, and prevents idle recovery from firing mid-retry. | defaulted |
| 11 | Track `turn_active` on machine session records (set `true` on successful `submit()`, cleared on `turn-ended`/`turn-failed`/`limit-hit` in `hook()`, persisted in `sessions.json`). | Lets `pollReadiness()` know which sessions have an open turn without querying the hub, and survives a machine service restart. | defaulted |

## Spec

### 1. Overview & Boundaries

This change fixes two distinct causes of Antigravity (`agy`) sessions getting stuck as "working" (`turn_ended: false`) while sitting idle at their `>` prompt:

1. **Silent dropped submits (primary root cause):** `machine/service.js:submit()` currently runs `tmux load-buffer`, `tmux paste-buffer -p`, and `tmux send-keys Enter` back-to-back with no delay, leaks the tmux buffer (`-d` missing), and never checks whether Antigravity actually received the input. When Antigravity drops the paste, the hub shifts the queue and marks `turn_ended: false`, deadlocking the session.
2. **Missed `Stop` hooks (safety net):** If Antigravity ever finishes a real turn without delivering its `Stop` hook, `machine/service.js` has no fallback to notice the session is idle and emit `turn-ended`.

**Connector boundary rule:** No file outside `connectors/` may compare `cli` to `'agy'` or reference `agy_conversation_id` / `agy_transcript`. All Antigravity-specific pane and transcript inspection lives in `connectors/agy/machine.js` and is exposed through three new optional machine-half members declared in `connectors/contract.js` and documented in `connectors/README.md`.

### 2. Connector Contract Additions

Files: `connectors/contract.js`, `connectors/README.md`.

Add three optional machine-half members to `OPTIONAL.machine` in `connectors/contract.js` and document them in `connectors/README.md` under "Optional members with no capability flag":

| Member | Signature | Purpose |
|---|---|---|
| `submitBaseline` | `submitBaseline(session, pane)` returns an opaque snapshot object | Captures pre-submit state (transcript size and input-box contents) before `submit()` pastes into tmux. |
| `submitCheck` | `submitCheck(session, pane, baseline)` returns `'accepted' \| 'pending-enter' \| 'dropped'` | Checks after paste + Enter whether the tool accepted the message (`'accepted'`), still holds pasted text in its input box (`'pending-enter'`), or dropped the paste (`'dropped'`). |
| `idleTurnState` | `idleTurnState(session, pane)` returns `{ state: 'idle-finished', event } \| { state: 'busy' } \| { state: 'unknown' }` | Checks during readiness polling whether a session with an active turn is actually sitting idle after finishing its turn; when `'idle-finished'`, `event` is the hook event object to pass to `service.hook(session.name, event)`. |

No manifest capability flag is added (these are optional members called only when present, matching `promptText`, `onTurnEnded`, and `retryStartupEnter`). No changes to `connectors/registry.json` are required.

### 3. Antigravity Connector Implementation (`connectors/agy/machine.js`)

Implement `submitBaseline`, `submitCheck`, and `idleTurnState` on `connectors/agy/machine.js`, using two internal helpers:

#### 3.1 Input-box extraction (`extractInputBox(pane)`)
- Split `pane` into lines.
- Find the last line containing `? for shortcuts`. If absent, return `null`.
- Scan upward from that line to find the two horizontal separator rules (lines matching `/^─{20,}\s*$/` after trimming right whitespace) immediately above `? for shortcuts`: the bottom border (`bottomIdx`) and top border (`topIdx`).
- If both borders are found with `topIdx < bottomIdx`, join the lines strictly between `topIdx` and `bottomIdx` with `\n` and strip a single leading `>` (and optional single space) from the first line, then trim whitespace. Return that string.
- If the borders cannot be located, return `null`.

#### 3.2 `submitBaseline(session, pane)`
- `transcriptSize`: if `session.source_transcript` is set, read `fs.statSync(session.source_transcript).size` (catching `ENOENT` or any fs error as `null`); otherwise `null`.
- `wasIdle`: `module.exports.readyText(session, pane)` && `!pane.includes('esc to cancel')`.
- `inputBox`: `wasIdle ? extractInputBox(pane) : null`.
- Return `{ transcriptSize, wasIdle, inputBox }`.

#### 3.3 `submitCheck(session, pane, baseline)`
1. **Transcript acceptance check (bound sessions):**
   - If `baseline.transcriptSize != null && session.source_transcript`:
     - Stat `session.source_transcript` (ignore errors). If `stat.size > baseline.transcriptSize`, read the new slice `[baseline.transcriptSize, stat.size]` as UTF-8, split by `\n`, and parse each non-empty line with `JSON.parse` (ignoring incomplete trailing lines).
     - If any parsed row has `row?.type === 'USER_INPUT'`, return `'accepted'`.
2. **First-turn binding check:**
   - If `baseline.transcriptSize == null && session.source_transcript`: return `'accepted'` (the first turn already finished and bound its transcript).
3. **Mid-turn submit (`!baseline.wasIdle`):**
   - If the pane was already busy before submit (e.g. **Send now** mid-turn), return `'accepted'` immediately (never re-paste into an already-running turn).
4. **Pane busy check:**
   - If `!module.exports.readyText(session, pane)` or `pane.includes('esc to cancel')` or `module.exports.promptText(pane)`, return `'accepted'` (Antigravity left the idle prompt and is now working or asking permission).
5. **Input-box check (still at idle `? for shortcuts` prompt):**
   - Let `currentBox = extractInputBox(pane)`.
   - If `currentBox !== null && currentBox !== '' && currentBox !== baseline.inputBox`, return `'pending-enter'` (the pasted text is sitting in the input box waiting for `Enter`).
   - Otherwise return `'dropped'` (the input box is empty or unchanged from the pre-submit placeholder and no `USER_INPUT` appeared).

#### 3.4 `idleTurnState(session, pane)`
- Only applies when `session.agy_conversation_id && session.source_transcript`. If either is missing, return `{ state: 'unknown' }`.
- If `!module.exports.readyText(session, pane)` or `pane.includes('esc to cancel')` or `module.exports.promptText(pane)`, return `{ state: 'busy' }`.
- Check `const box = extractInputBox(pane)`:
  - If `box === null`, return `{ state: 'unknown' }`.
  - If `box !== '' && !/^Auto mode:/i.test(box)`, return `{ state: 'unknown' }` (text is sitting in the input box; do not close the turn).
- Inspect `session.source_transcript`:
  - Read up to the last `65536` bytes of `session.source_transcript` (catching errors → `{ state: 'unknown' }`).
  - Split by `\n` (skipping the first line if the read started mid-file after offset 0), parse each complete JSON line (ignoring malformed lines), and find the last row with `row?.type === 'USER_INPUT' || row?.type === 'PLANNER_RESPONSE'`.
  - If the last such row has `row.type === 'PLANNER_RESPONSE'`, return:
    ```js
    {
      state: 'idle-finished',
      event: {
        type: 'turn-ended',
        conversation_id: session.agy_conversation_id,
        agy_transcript: session.source_transcript,
        synthetic: true,
      },
    }
    ```
  - Otherwise (last row is `USER_INPUT`, or no `USER_INPUT`/`PLANNER_RESPONSE` found), return `{ state: 'busy' }`.

### 4. Machine Service Changes (`machine/service.js`)

#### 4.1 Constructor Timing Options
Accept optional timing overrides on `MachineService` constructor (all with safe production defaults, overridable in tests):
- `pasteSettleMs = 50`: delay between `paste-buffer` and `send-keys Enter`.
- `submitVerifyTimeoutMs = 2500`: max wait per submit attempt when polling `submitCheck`.
- `submitVerifyPollMs = 150`: interval between `submitCheck` polls.
- `submitMaxRetries = 2`: max retries after the initial attempt (3 total attempts).
- `idleTurnGraceMs = 20_000`: continuous idle time required before emitting synthetic `turn-ended`.

#### 4.2 Hardened `submit(name, text)`
1. Validate session (`this.managed(name)`, `end_reason`, `status !== 'ready'`).
2. Serialize per session using `this.submitQueues` (a `Map` of session name → tail promise) so concurrent submits to the same session never interleave tmux commands.
3. Mark `session._submitting = true` and `session._idleSince = 0` for the duration of the submit (cleared in `finally`).
4. Helper `pasteAndEnter(name, text)`:
   - Load uniquely named tmux buffer `wc-${crypto.randomUUID()}` via `load-buffer -b <buffer> -`. Throw 409 on failure.
   - Paste with `-d` (`paste-buffer -p -d -b <buffer> -t <name>`). If `!pasted.ok`, delete the buffer (`delete-buffer -b <buffer>`) and throw 409 without sending `Enter`.
   - If `this.pasteSettleMs > 0`, sleep `this.pasteSettleMs` ms.
   - Send `Enter` (`send-keys -t <name> Enter`). Throw 409 if `!enter.ok`.
5. If the connector does **not** define both `submitBaseline` and `submitCheck`:
   - Run `pasteAndEnter(name, text)` once.
   - If `adapters[session.cli]?.retryStartupEnter`, call `this.retryPiStartupEnter(session)`.
   - Set `session.turn_active = true`, `session._idleSince = 0`, persist sessions, and return.
6. If the connector **does** define `submitBaseline` and `submitCheck`:
   - Capture pre-submit pane (`this.pane(name)`) and `baseline = adapter.submitBaseline(session, prePane)`.
   - Attempt loop (`attempt = 0` to `this.submitMaxRetries`, inclusive):
     - On `attempt === 0`, run `await pasteAndEnter(name, text)`.
     - Poll `adapter.submitCheck(session, pane, baseline)` every `this.submitVerifyPollMs` ms until `Date.now() >= deadline` (`Date.now() + this.submitVerifyTimeoutMs`):
       - Re-check that `this.sessions[name] === session && !session.end_reason && session.status === 'ready'` (abort with 409 if the session stopped/died).
       - Capture pane (`this.pane(name)`).
       - Call `verdict = adapter.submitCheck(session, pane, baseline)`.
       - If `verdict === 'accepted'`: set `session.turn_active = true`, `session._idleSince = 0`, persist sessions, and return!
     - After the attempt's timeout expires with `verdict !== 'accepted'`:
       - If `attempt < this.submitMaxRetries`:
         - If `verdict === 'pending-enter'`: send only `Enter` (`send-keys -t <name> Enter`, throwing 409 on failure) — **never** re-paste while text is still in the input box!
         - If `verdict === 'dropped'`: run `await pasteAndEnter(name, text)` again.
       - Else (all retries exhausted):
         - Do **not** set `session.turn_active = true`.
         - Throw `Object.assign(new Error('session did not accept submitted message'), { status: 503 })`.
         - Because `/v1/sessions/:name/submit` returns 503, `viewer/app/sessions.js:deliver()` leaves the message at the front of `target.queue`, records `delivery_error`, does **not** set `turn_ended = false`, and retries on the 5-second queue timer.

#### 4.3 `pending_initial` Preservation in `checkReady(session)`
In `checkReady(session)` (`machine/service.js:1265-1277`):
- When `session.pending_initial` is non-empty:
  - Set `session.status = 'ready'`, `session.ready_at = new Date().toISOString()`, clear `session.pending_initial = ''`, and persist before calling `this.submit(session.name, initial)`.
  - Wrap `await this.submit(session.name, initial)` in `try/catch`:
    - If `submit()` throws, restore `session.pending_initial = initial` and `session.status = 'starting'`, persist sessions, and return `false` (do **not** emit `'ready'` yet; the next 2-second `pollReadiness()` tick retries it, and the existing 30-second stuck check still bounds infinite startup loops).

#### 4.4 `turn_active` Tracking in `hook(session, event, opts)`
- When `hook()` processes a non-ignored `turn-ended`, `turn-failed`, or `limit-hit`:
  - Set `current.turn_active = false` and `current._idleSince = 0`.
  - Persist sessions (already called on `turn-ended`; also persist on `turn-failed` and `limit-hit` when `turn_active` changed).

#### 4.5 Idle Turn-End Recovery in `pollReadiness()`
In `pollReadiness()` (`machine/service.js:1289-1299`), add a check for every session where:
- `s.status === 'ready' && !s.prompt_open && !s.end_reason && !s._submitting && s.turn_active && adapters[s.cli]?.idleTurnState`
- Capture `pane = this.pane(s.name)` (catch → reset `s._idleSince = 0` and return).
- Call `const check = adapters[s.cli].idleTurnState(s, pane)`.
- If `check?.state === 'idle-finished' && check.event`:
  - If `!s._idleSince`, set `s._idleSince = Date.now()`.
  - Else if `Date.now() - s._idleSince >= this.idleTurnGraceMs`:
    - Set `s._idleSince = 0`.
    - Call `await this.hook(s.name, check.event)`.
- Else:
  - Set `s._idleSince = 0`.

### 5. Non-Goals & Edge Cases

- **No changes to `viewer/app/sessions.js` or browser UI:** `viewer/app/sessions.js:deliver()` already handles non-2xx `/submit` errors by keeping the message queued and retrying on the 5-second timer, and `viewer/app/sessions.js:event()` already handles `turn-ended` events identically whether real or synthetic.
- **No false double-submit:** If Antigravity accepted the message and wrote `USER_INPUT` to `source_transcript` (even if the turn already finished before the first poll), `submitCheck` sees `USER_INPUT` past `baseline.transcriptSize` and returns `'accepted'` without retrying. If text is stuck in the input box, only `Enter` is retried, never a second paste. If the pane was already busy (`!baseline.wasIdle`, e.g. Send now mid-turn), `submitCheck` returns `'accepted'` immediately.
- **No false early turn-end:** Idle recovery requires ALL of: `session.turn_active === true`, `!session._submitting`, `agy_conversation_id` and `source_transcript` bound, pane showing idle `? for shortcuts` with no `esc to cancel` and empty/placeholder input box, transcript tail ending with `PLANNER_RESPONSE` after `USER_INPUT`, and continuous observation for `idleTurnGraceMs` (20s).
- **Duplicate `Stop` hook after synthetic recovery:** If a delayed real `Stop` hook arrives after synthetic `turn-ended` already cleared `turn_active`, `hook()` forwards it harmlessly; `viewer/app/sessions.js` sets `turn_ended = true` (idempotent) if no new turn started, or if a new turn already started, the real `Stop` hook belongs to the older turn? Wait — in `agy`, `Stop` hooks run synchronously before returning to `? for shortcuts` (or within milliseconds), so a 20s grace window makes a delayed late `Stop` hook after 20s a rare path; nevertheless, if `turn-ended` already fired synthetically and `turn_active` is false, `idleTurnState` will not fire again until the next `submit()`.

### 6. Validation Commands

Targeted tests covering all changed areas (full run is owned by the pusher per `AGENTS.md`):

- `node --test machine/test/connectors-contract.test.js`
- `node --test machine/test/name-guard.test.js`
- `node --test machine/test/service.test.js`
- `node --test machine/test/agy-submit-recovery.test.js`
- `node --test viewer/test/app-hub.test.js`

New test file `machine/test/agy-submit-recovery.test.js` (using `test-support/run-dir.js` for temp dirs and fake tmux, never `os.tmpdir()` directly) must cover:
1. `paste-buffer -d` deletes the temp buffer on success, and `delete-buffer` cleans it up without sending `Enter` when `paste-buffer` fails.
2. `submit()` succeeds immediately when `agy` pane leaves idle (`esc to cancel`) or `source_transcript` appends `USER_INPUT` (including fast-turn case where pane is already back at `? for shortcuts`).
3. `submit()` retries `Enter` only (no second `paste-buffer`) when pasted text remains in the `>` input box (`pending-enter`).
4. `submit()` re-pastes and retries when the input box stays empty/placeholder and transcript does not grow (`dropped`), succeeding on retry.
5. `submit()` returns 503 and does not set `turn_active` when all retries fail; `checkReady()` restores `pending_initial` and `status: 'starting'` on initial-submit failure and succeeds on the next readiness tick.
6. Mid-turn `submit()` (pane already busy with `esc to cancel`) pastes once and returns without looping.
7. `pollReadiness()` emits synthetic `turn-ended` after `idleTurnGraceMs` of continuous idle prompt + `PLANNER_RESPONSE` in transcript, clears `turn_active`, and does **not** emit when: (a) pane shows `esc to cancel`, (b) transcript ends in `USER_INPUT` with no `PLANNER_RESPONSE`, (c) input box has non-placeholder text, (d) `_submitting` is true, or (e) idle duration is below `idleTurnGraceMs`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** pending launch

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-28: Mapper finished (`7f1f09ef`), wrote `docs/maps/session-submit-turns.md`, `docs/maps/agy-turn-contract.md`, and `docs/plans/agy-stuck-working/MAP.md`. Checked `session leads`: only `1934178a609d` ("Theme support for the graph viewer") is active, no overlap.
- 2026-11-28: Re-checked `session leads` before setting `ready-for-review`: `1934178a609d` is `done`, no overlapping active threads.

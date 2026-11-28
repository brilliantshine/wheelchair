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
| 8 | Verify and retry Antigravity submits inside `machine/service.js` `/submit`: after pasting + settle pause + Enter, poll for acceptance (new `USER_INPUT` in transcript or pane leaving idle prompt). Re-send Enter if text is stuck in the input box, or re-paste + Enter if the box is empty and transcript did not advance (up to 2 retries). Return 503 if still unaccepted so the hub keeps the message queued for its 5s retry timer. | Collin picked "Verify and retry on submit" on Q1. | user |
| 9 | Auto-recover missed `Stop` hooks after ~20s continuously at the idle prompt (`? for shortcuts`, no `esc to cancel`, empty input box) with the bound transcript showing a `PLANNER_RESPONSE` after the last `USER_INPUT`, by emitting a synthetic `turn-ended` event through `hook()`. | Collin picked "Auto-recover after ~20s idle" on Q2. | user |
| 10 | Serialize `submit()` calls per session in `machine/service.js`, and skip idle-turn recovery while a submit is in progress. | Prevents concurrent submits (e.g. Send now racing with queue delivery) from interleaving pastes, and prevents idle recovery from firing mid-retry. | defaulted |
| 11 | Track `turn_active` and `turn_transcript_offset` on machine session records (persisted in `sessions.json`), while keeping all transient flags (`submitting`, `idleSince`, `pendingPastes`, `submitQueues`, `turnEndSeq`) in process-local `Map`s on `MachineService`. | Survives machine restarts cleanly without ever persisting transient runtime flags to disk. | review-round-1 |
| 12 | Keep worst-case `/submit` verification under ~3.2 s (`submitVerifyTimeoutMs = 1000`, `submitVerifyPollMs = 100`, `submitMaxRetries = 2`) and raise the hub's `/submit` request timeout in `viewer/app/sessions.js:583` to `10_000` ms. | Prevents the hub's default 5 s request timeout from abandoning an in-flight retry that Antigravity subsequently accepts. | review-round-1 |
| 13 | Add an `'inconclusive'` verdict to `submitCheck` (never re-pasting on unreadable pane borders or transcript stat/read errors), and check for an existing pending paste in the input box before pasting on attempt 0 across requests. | Prevents duplicate pastes both within a request and across hub/startup retries. | review-round-1 |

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
| `submitBaseline` | `submitBaseline(session, pane)` returns `{ bound, transcriptSize, wasIdle, inputBox, hasPendingText }` | Captures pre-submit state before `submit()` pastes into tmux. |
| `submitCheck` | `submitCheck(session, pane, baseline, text)` returns `'accepted' \| 'pending-enter' \| 'dropped' \| 'inconclusive'` | Checks after paste + Enter whether the tool accepted the message (`'accepted'`), still holds pasted text in its input box (`'pending-enter'`), cleanly dropped the paste (`'dropped'`), or cannot be determined (`'inconclusive'`, never re-pasted). |
| `idleTurnState` | `idleTurnState(session, pane)` returns `{ state: 'idle-finished', event } \| { state: 'busy' } \| { state: 'unknown' }` | Checks during readiness polling whether a session with an active turn is sitting idle after finishing its turn; when `'idle-finished'`, `event` is the hook event object to pass to `service.hook(session.name, event)`. |

In `connectors/contract.js:validate(manifest, half, mod)`:
- When `half === 'machine'`:
  - If either `'submitBaseline' in mod` or `'submitCheck' in mod`, require both `typeof mod.submitBaseline === 'function'` and `typeof mod.submitCheck === 'function'` (else `fail('submitBaseline/submitCheck')`).
  - If `'idleTurnState' in mod`, require `typeof mod.idleTurnState === 'function'` (else `fail('idleTurnState')`).

No manifest capability flag is added and no changes to `connectors/registry.json` are required.

### 3. Antigravity Connector Implementation (`connectors/agy/machine.js`)

Live `agy` 1.5.19 pane observations (captured in fixtures under `machine/test/fixtures/agy/`):
- **Idle empty prompt:** Shows `? for shortcuts` on the bottom footer, no `esc to cancel`, and between the last two horizontal `─{20,}` rules shows either `>` (empty) or `> Auto mode: ...` (placeholder on a fresh screen).
- **Pasted text sitting in the input box (waiting for Enter):** Antigravity **hides** `? for shortcuts` while text is in the input box, does **not** show `esc to cancel`, and shows the pasted text between the last two `─{20,}` rules.
- **Working turn:** Shows `esc to cancel` on the bottom footer (no `? for shortcuts`).
- **Permission prompt:** Shows `Requesting permission for:` and `Run this command?` (`promptText(pane)`).

Implement `submitBaseline`, `submitCheck`, and `idleTurnState` on `connectors/agy/machine.js`, using these internal helpers:

#### 3.1 Input-box extraction (`extractInputBox(pane)`)
- Split `pane` into lines.
- Scan upward from the last line for the last two horizontal separator rules matching `/^─{20,}\s*$/` (after trimming trailing whitespace): `bottomIdx` (lower rule) and `topIdx` (upper rule, `topIdx < bottomIdx`). Do **not** require `? for shortcuts` below `bottomIdx` (because Antigravity hides `? for shortcuts` when text sits in the input box).
- Join the lines strictly between `topIdx` and `bottomIdx` with `\n`, strip a single leading `>` (and optional single space) from the first line, and trim whitespace. Return `{ box, topIdx }` (or `null` if two borders cannot be found).
- Helper `isEmptyOrPlaceholder(box)`: returns `true` when `box === '' || /^Auto mode:/i.test(box)`.

#### 3.2 `submitBaseline(session, pane)`
- `bound`: `Boolean(session.source_transcript)`.
- `transcriptSize`: if `bound`, read `fs.statSync(session.source_transcript).size` (catching any error as `null`); else `null`.
- `working`: `pane.includes('esc to cancel') || module.exports.promptText(pane)`.
- `wasIdle`: `module.exports.readyText(session, pane) && !working`.
- `extracted`: `extractInputBox(pane)`.
- `inputBox`: `extracted ? extracted.box : null`.
- `hasPendingText`: `!working && extracted !== null && !isEmptyOrPlaceholder(extracted.box)`.
- Return `{ bound, transcriptSize, wasIdle, inputBox, hasPendingText }`.

#### 3.3 `submitCheck(session, pane, baseline, text)`
Evaluate in this exact order:
1. **Bound transcript acceptance check:**
   - If `baseline.bound`:
     - If `baseline.transcriptSize === null`: we could not stat the bound transcript before submit, so we cannot prove a drop; continue to working/pending-enter checks below, and never return `'dropped'`.
     - Else stat `session.source_transcript` (on error, mark `transcriptReadable = false` so we never return `'dropped'`). If `stat.size > baseline.transcriptSize`, read bytes `[baseline.transcriptSize, stat.size]` as UTF-8, split by `\n`, and parse each non-empty line with `JSON.parse` (ignoring incomplete trailing lines). If any parsed row has `row?.type === 'USER_INPUT'`, return `'accepted'`.
2. **First-turn binding check:**
   - If `!baseline.bound && session.source_transcript`: return `'accepted'` (the first turn already finished and bound its transcript).
3. **Mid-turn submit (`!baseline.wasIdle && !baseline.hasPendingText`):**
   - If the pane was already busy before submit (e.g. **Send now** mid-turn), return `'accepted'` immediately (never re-paste into an already-running turn).
4. **Pane working / permission check:**
   - If `pane.includes('esc to cancel') || module.exports.promptText(pane)`, return `'accepted'`.
5. **Unbound first-turn scrollback check:**
   - If `!baseline.bound && typeof text === 'string' && text.startsWith('[wc:role]')`:
     - Extract `extracted = extractInputBox(pane)`. If `extracted` is found and lines above `extracted.topIdx` contain `> [wc:role]`, return `'accepted'` (guards against a quick first turn finishing before the first capture).
6. **Input-box check:**
   - Let `extracted = extractInputBox(pane)`.
   - If `extracted === null`: return `'inconclusive'` (borders unreadable; never re-paste).
   - If `!isEmptyOrPlaceholder(extracted.box) && (baseline.hasPendingText || extracted.box !== baseline.inputBox)`: return `'pending-enter'` (pasted text is sitting in the input box waiting for `Enter`).
7. **Dropped check:**
   - Only when `module.exports.readyText(session, pane)` AND `!pane.includes('esc to cancel')` AND `isEmptyOrPlaceholder(extracted.box)` AND `(!baseline.bound || (baseline.transcriptSize !== null && transcriptReadable))`: return `'dropped'`.
8. **Fallback:** return `'inconclusive'` (never re-paste when uncertain).

#### 3.4 `idleTurnState(session, pane)`
- Only applies when `session.agy_conversation_id && session.source_transcript`. Otherwise return `{ state: 'unknown' }`.
- If `!module.exports.readyText(session, pane) || pane.includes('esc to cancel') || module.exports.promptText(pane)`, return `{ state: 'busy' }`.
- Let `extracted = extractInputBox(pane)`. If `extracted === null || !isEmptyOrPlaceholder(extracted.box)`, return `{ state: 'unknown' }`.
- Inspect `session.source_transcript` against the active turn's watermark `watermark = Number.isInteger(session.turn_transcript_offset) && session.turn_transcript_offset >= 0 ? session.turn_transcript_offset : 0`:
  - Stat `session.source_transcript` (on error → `{ state: 'unknown' }`).
  - If `stat.size <= watermark`, return `{ state: 'busy' }` (no new bytes since this turn was submitted).
  - Read from `start = Math.max(watermark, stat.size - 65536)` to `stat.size`.
  - If `start > 0`, check whether the byte at `start - 1` is `0x0a` (`\n`). Only discard the first line of the slice if `start > 0` AND the byte at `start - 1` is **not** `0x0a`.
  - Parse each non-empty line with `JSON.parse` (ignoring malformed lines).
  - Track `sawUserInput` and `lastType` across the parsed rows in this slice:
    - If `start === watermark`: require `sawUserInput === true` AND `lastType === 'PLANNER_RESPONSE'`.
    - If `start > watermark` (the turn's output exceeded 64 KiB, so `USER_INPUT` was earlier than `start` but after `watermark`): require `lastType === 'PLANNER_RESPONSE'`.
  - If satisfied, return:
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
  - Otherwise return `{ state: 'busy' }`.

#### 3.5 Duplicate `Stop` Guard in `onTurnEnded(session, event)`
- Keep existing first-turn `[wc:role]` binding and `agy_conversation_id` check unchanged.
- When `event.synthetic` is truthy: record `session.synthetic_ended_size = statSize(session.source_transcript)` (best-effort `statSync().size` or `null`).
- When `!event.synthetic` (a real `Stop` hook): if `session.turn_active === false && session.synthetic_ended_size != null`:
  - Check current `statSize(session.source_transcript)`: if it equals `session.synthetic_ended_size` (no new turn ran since synthetic recovery), clear `session.synthetic_ended_size = null` and return `{ ignored: true }`.
  - Otherwise clear `session.synthetic_ended_size = null` and accept normally.

### 4. Machine Service & Hub Changes (`machine/service.js`, `viewer/app/sessions.js`)

#### 4.1 Constructor Timing Options & Process-Local Maps (`machine/service.js`)
Accept optional timing overrides on `MachineService` constructor:
- `pasteSettleMs = 50`
- `submitVerifyTimeoutMs = 1000`
- `submitVerifyPollMs = 100`
- `submitMaxRetries = 2` (3 total attempts; worst-case submit ~3.2 s)
- `idleTurnGraceMs = 20_000`

Store all transient runtime state in process-local `Map`s on `MachineService` (never on `session` objects serialized by `persistSessions()`):
- `this.submitQueues = new Map()` (per-session promise tail)
- `this.submitting = new Set()` (session names currently inside `submit()`)
- `this.idleSince = new Map()` (session name → `Date.now()` when continuous idle began)
- `this.turnEndSeq = new Map()` (session name → monotonic counter incremented on every non-ignored turn end/fail/limit in `hook()`)

Clean up map entries in `stop(name)` / `stopFatal(session)`.

#### 4.2 Hub `/submit` Timeout (`viewer/app/sessions.js`)
In `viewer/app/sessions.js:583`, pass an explicit `10_000` ms timeout to `hub.call(thread.machine, \`/v1/sessions/\${encodeURIComponent(target.name)}/submit\`, 'POST', { text: submitted }, 10_000)`. Combined with the machine's ~3.2 s worst-case verification budget, the hub will not time out and resend a message while the machine is still verifying it.

#### 4.3 Hardened `submit(name, text, { allowStarting = false } = {})` (`machine/service.js`)
1. Quick pre-check `this.managed(name)` (throws 404 if unknown).
2. Serialize per session on `this.submitQueues`:
   ```js
   const prev = this.submitQueues.get(name) || Promise.resolve();
   const next = prev.catch(() => {}).then(() => this.runSubmit(name, text, { allowStarting }));
   this.submitQueues.set(name, next);
   try { return await next; } finally { if (this.submitQueues.get(name) === next) this.submitQueues.delete(name); }
   ```
3. Inside `runSubmit(name, text, { allowStarting })`:
   - Helper `assertLive()`: verifies `this.sessions[name] === session && !session.end_reason && (allowStarting ? session.status === 'starting' : session.status === 'ready')`; throws 409 otherwise.
   - Call `assertLive()`.
   - Add `name` to `this.submitting` and `this.idleSince.delete(name)` (removed from `this.submitting` in `finally`).
   - Helper `pasteAndEnter()`:
     - `assertLive()`.
     - Load uniquely named tmux buffer `wc-${crypto.randomUUID()}` via `load-buffer -b <buffer> -`. Throw 409 on failure.
     - Paste with `-d`: `paste-buffer -p -d -b <buffer> -t <name>`. If `!pasted.ok`, run `delete-buffer -b <buffer>` and throw 409 without sending `Enter`.
     - If `this.pasteSettleMs > 0`, sleep `this.pasteSettleMs` ms and call `assertLive()`.
     - Send `Enter`: `send-keys -t <name> Enter`. Throw 409 if `!enter.ok`.
   - Record `const endSeqBefore = this.turnEndSeq.get(name) || 0;`.
   - If the connector does **not** define both `submitBaseline` and `submitCheck`:
     - Run `await pasteAndEnter()`.
     - If `adapters[session.cli]?.retryStartupEnter`, call `this.retryPiStartupEnter(session)`.
     - If `(this.turnEndSeq.get(name) || 0) === endSeqBefore`, set `session.turn_active = true`, clear `session.synthetic_ended_size = null`, and `await this.persistSessions()`.
     - Return.
   - If the connector **does** define `submitBaseline` and `submitCheck`:
     - Capture pre-submit pane (`this.pane(name)`) and `baseline = adapter.submitBaseline(session, prePane)`.
     - Attempt loop (`attempt = 0` to `this.submitMaxRetries`, inclusive):
       - On `attempt === 0`:
         - If `baseline.hasPendingText`: send `Enter` only (`send-keys -t <name> Enter`, throwing 409 on failure) — resumes a pending paste left in the input box by a previous failed request instead of double-pasting!
         - Else: run `await pasteAndEnter()`.
       - Verification poll (`const deadline = Date.now() + this.submitVerifyTimeoutMs; let verdict = 'inconclusive';`):
         - `do { ... } while (Date.now() < deadline)` (always runs at least once, even when `submitVerifyTimeoutMs === 0`):
           - `assertLive()`.
           - If `(this.turnEndSeq.get(name) || 0) !== endSeqBefore`: verdict is `'accepted'` (real end event already arrived during verification); break.
           - Capture pane (`this.pane(name)`).
           - `verdict = adapter.submitCheck(session, pane, baseline, text)`.
           - If `verdict === 'accepted'`, break.
           - If `Date.now() < deadline`, sleep `Math.min(this.submitVerifyPollMs, deadline - Date.now())` ms.
       - If `verdict === 'accepted'`:
         - Only if `(this.turnEndSeq.get(name) || 0) === endSeqBefore`:
           - Set `session.turn_active = true`.
           - Set `session.turn_transcript_offset = baseline.transcriptSize ?? 0`.
           - Clear `session.synthetic_ended_size = null`.
           - `await this.persistSessions()`.
         - Return.
       - If `attempt < this.submitMaxRetries`:
         - If `verdict === 'pending-enter'`: `assertLive()`, send `Enter` only (`send-keys -t <name> Enter`, throwing 409 on failure).
         - Else if `verdict === 'dropped'`: run `await pasteAndEnter()`.
         - Else (`verdict === 'inconclusive'`): break out of retry loop immediately without re-pasting!
     - If loop exits without `'accepted'`:
       - Do **not** set `session.turn_active = true`.
       - Throw `Object.assign(new Error('session did not accept submitted message'), { status: 503 })`.

#### 4.4 Durable Startup Submission in `checkReady(session)` (`machine/service.js`)
In `checkReady(session)` (`machine/service.js:1265-1277`):
- When `this.readyText(session, pane)` is true:
  - If `session.pending_initial`:
    - Call `await this.submit(session.name, session.pending_initial, { allowStarting: true })` **before** setting `session.status = 'ready'` or clearing `session.pending_initial`.
    - Wrap in `try/catch`: if `submit()` throws, leave `session.pending_initial` and `session.status` (`'starting'` / `'stuck'`) untouched and fall through to the existing 30-second stuck check (`age >= 30_000`) below!
    - On success: clear `session.pending_initial = ''`.
  - Set `session.status = 'ready'`, `session.ready_at = new Date().toISOString()`, `await this.persistSessions()`, and emit `'ready'` as before.

#### 4.5 Terminal `/keys` Submissions in `raw(name, keys)` (`machine/service.js`)
In `raw(name, keys)` (`machine/service.js:1346`):
- After `send-keys` succeeds, if `(keys === 'Enter' || keys === 'C-m') && session.status === 'ready' && adapters[session.cli]?.idleTurnState`:
  - Capture `baseline = adapters[session.cli].submitBaseline?.(session, '')` (or stat `session.source_transcript` size via `submitBaseline`) before or on Enter, set `session.turn_active = true`, `session.turn_transcript_offset = baseline?.transcriptSize ?? 0`, `session.synthetic_ended_size = null`, `this.idleSince.delete(name)`, and `this.persistSessions().catch(() => {})`.

#### 4.6 `turn_active` Tracking in `hook(session, event, opts)` (`machine/service.js`)
- On non-ignored `turn-ended`, `turn-failed`, or `limit-hit`:
  - Increment `this.turnEndSeq.set(session, (this.turnEndSeq.get(session) || 0) + 1)`.
  - Clear `this.idleSince.delete(session)`.
  - Set `current.turn_active = false`.
  - Persist sessions (already persisted for `turn-ended`; also persist for `turn-failed` and `limit-hit`).

#### 4.7 Idle Turn-End Recovery in `pollReadiness()` (`machine/service.js`)
In `pollReadiness()`, for every session where `adapters[s.cli]?.idleTurnState`:
- If `s.status !== 'ready' || s.prompt_open || s.end_reason || this.submitting.has(s.name) || !s.turn_active`:
  - `this.idleSince.delete(s.name)` and skip.
- Capture `pane = this.pane(s.name)` (on error: `this.idleSince.delete(s.name)` and skip).
- Call `const check = adapters[s.cli].idleTurnState(s, pane)`.
- If `check?.state === 'idle-finished' && check.event`:
  - const now = Date.now();
  - const since = this.idleSince.get(s.name);
  - If (!since) { `this.idleSince.set(s.name, now)`; }
  - Else if (`now - since >= this.idleTurnGraceMs`) {
    - Claim synchronously before awaiting: `s.turn_active = false; this.idleSince.delete(s.name);`
    - `await this.hook(s.name, check.event);`
  }
- Else:
  - `this.idleSince.delete(s.name)`.

### 5. Non-Goals & Scope Notes

- **Hub behavior (`viewer/app/sessions.js`):** Only the `/submit` request timeout in `deliver()` (`viewer/app/sessions.js:583`) is raised to `10_000` ms. Note that `deliver()` holds the per-thread lock while waiting on `/submit` (~150 ms normally, up to ~3.2 s on a 3-attempt failure). Queue retry and `turn-ended` handling in `viewer/app/sessions.js` remain unchanged.
- **Pre-upgrade stuck sessions:** Sessions already stuck with `turn_active === undefined` before upgrading the machine service recover on their next submit / **Send now** (or restart); all turns submitted after upgrade are tracked.
- **Existing fixture updates (`machine/test/service.test.js`):**
  - Update line 231's assertion from `/paste-buffer -p -b .* -t wc-t-lead/` to `/paste-buffer -p -d -b .* -t wc-t-lead/`.
  - Update line 1385's static Antigravity startup test (`Antigravity start, prompt polling, status and login completion`) so its fake tmux transitions the pane (e.g. showing `esc to cancel` after `send-keys ... Enter` or passing `pane` fixture) so startup submission verifies cleanly under `submitCheck`.
- **Real Antigravity pane fixtures:** Add captured live Antigravity pane fixtures under `machine/test/fixtures/agy/` for working (`esc to cancel`) and pasted-text-in-box (hidden `? for shortcuts`), and use them in tests.

### 6. Validation Commands

Targeted commands covering all changed areas (full run is owned by the pusher per `AGENTS.md`):

- `node --test machine/test/connectors-contract.test.js`
- `node --test machine/test/name-guard.test.js`
- `node --test machine/test/service.test.js`
- `node --test machine/test/agy-submit-recovery.test.js`
- `node --test viewer/test/app-hub.test.js`

New test file `machine/test/agy-submit-recovery.test.js` (using `test-support/run-dir.js` `makeTemp` and `withEnv({ HOME: root })` for any Antigravity launch so real `~/.gemini/config/hooks.json` is never touched) must cover:
1. `paste-buffer -p -d` deletes the temp buffer on success; failed `paste-buffer` calls `delete-buffer` and never sends `Enter`.
2. `submit()` succeeds on `esc to cancel` pane fixture, on `USER_INPUT` appended to `source_transcript` (including fast-turn case already back at `? for shortcuts`), and when a real `turn-ended` hook arrives during verification (leaving `turn_active === false`).
3. `submit()` retries `Enter` only (no second `paste-buffer`) when pasted text sits in the `>` box (using the live pasted-text fixture with `? for shortcuts` hidden), AND resumes a pending paste with `Enter`-only across a subsequent `/submit` request.
4. `submit()` re-pastes and retries when the input box stays empty/placeholder and transcript does not grow (`dropped`), succeeding on retry.
5. `submit()` returns `'inconclusive'` (503, no re-paste) when borders are missing or `statSync` fails on a bound transcript; `submitVerifyTimeoutMs: 0` still executes at least one check per attempt.
6. `checkReady()` keeps `pending_initial` and `status: 'starting'` when initial submit fails, retries on next tick, and transitions to `'stuck'` after 30 s if startup submit keeps failing.
7. Mid-turn `submit()` (pane already showing `esc to cancel`) pastes once and returns without looping; concurrent `submit()` calls serialize cleanly and a failed submit does not poison the next caller.
8. `pollReadiness()` emits synthetic `turn-ended` after `idleTurnGraceMs` of continuous idle prompt + `USER_INPUT` and `PLANNER_RESPONSE` after `turn_transcript_offset`, ignores a subsequent duplicate real `Stop` at the same transcript size, and does **not** emit when: (a) pane shows `esc to cancel`, (b) transcript only has an older turn's `PLANNER_RESPONSE` before `turn_transcript_offset`, (c) transcript ends in `USER_INPUT` with no `PLANNER_RESPONSE`, (d) input box has non-placeholder text, (e) permission prompt is open (and resets idle timer), (f) submit is in progress, or (g) idle duration is below `idleTurnGraceMs`.
9. `connectors/contract.js` unit test in `machine/test/connectors-contract.test.js` verifying `submitBaseline`/`submitCheck` pairing and `idleTurnState` function type check.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Missed `Stop` hook on the very first `[wc:role]` turn before `agy_conversation_id` and `source_transcript` are bound cannot be auto-recovered by `idleTurnState`. | Antigravity only exposes its conversation ID and transcript path in the `Stop` hook payload (0 missed `Stop` hooks observed across 21 live sessions); the first turn's submit itself is still verified via pane/scrollback. | review-round-1 |
| Mid-turn **Send now** submits while Antigravity is actively working (`esc to cancel`) paste once with the 50 ms settle pause and do not retry. | Antigravity queues mid-turn input locally without immediately writing `USER_INPUT` to the transcript; retrying a paste mid-turn would risk duplicating an accepted message. | review-round-1 |
| A real `Stop` hook delayed by >20 s arriving *after* synthetic recovery already closed that turn AND a subsequent turn has already started could end the new turn early. | Rare path per `realism.md`: requires both a >20 s hung `Stop` hook and a queued turn starting before it arrives. A duplicate `Stop` arriving while no new turn has started is ignored by `onTurnEnded`. | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | Submit retry loop (~7.5 s) exceeds hub's 5 s `machine-client.js:73` timeout, risking duplicate delivery | upheld | Reduced verify budget to ~3.2 s (1 s × 3) and raised hub `/submit` timeout to 10 s (Spec §4.1, §4.2; Decision 12) |
| intent | major | `extractInputBox` returning `null` mapped to `'dropped'` and re-pasted | upheld | Added `'inconclusive'` verdict that never re-pastes (Spec §3.3, §4.3; Decision 13) |
| intent | major | Unverified live pane assumptions (`? for shortcuts` hides when text is in the input box) | upheld | Verified live on `agy` 1.5.19: `? for shortcuts` does hide with pasted text; updated `extractInputBox`/`submitCheck` and added live fixtures (Spec §3, §5) |
| intent | minor | First `[wc:role]` turn missed `Stop` hook cannot be auto-recovered | upheld | Documented explicitly in Accepted Risks |
| intent | minor | Unresolved "Wait —" question in Spec §5 about duplicate `Stop` hook | upheld | Removed prose question, added `synthetic_ended_size` duplicate guard in `onTurnEnded` (Spec §3.5), recorded delayed-during-next-turn race in Accepted Risks |
| intent | minor | `_submitting` persisted on `session` object by `persistSessions()` | upheld | Moved all runtime flags to process-local `Map`/`Set` on `MachineService` (Spec §4.1; Decision 11) |
| intent | minor | `deliver()` holds per-thread lock during `/submit`, contradicting "nothing in sessions.js affected" | upheld | Updated Spec §5 to document the 10 s timeout and thread-lock wait |
| mechanics | blocking | Submit loop exceeds hub 5 s timeout | upheld | Same fix as intent blocking finding (Spec §4.1, §4.2) |
| mechanics | blocking | First turn missed `Stop` and quick first-turn double-paste | upheld | Added unbound `[wc:role]` scrollback check in `submitCheck` (Spec §3.3 step 5) and documented first-turn missed-Stop exclusion in Accepted Risks |
| mechanics | blocking | Pending paste can be double-pasted across requests | upheld | Added `hasPendingText` pre-submit check so attempt 0 sends `Enter`-only when pasted text is already in the box (Spec §3.2, §4.3; Decision 13) |
| mechanics | blocking | `transcriptSize: null` conflates stat failure with unbound session; unreadable box/transcript falls through to `'dropped'` | upheld | Separated `bound` boolean from `transcriptSize` and added `'inconclusive'` verdict (Spec §3.2, §3.3) |
| mechanics | major | `checkReady()` clears `pending_initial` before acceptance; 30 s stuck check never reached on repeated submit failure | upheld | Keep `status: 'starting'` and `pending_initial` until `submit(..., { allowStarting: true })` succeeds; fall through to 30 s stuck check on error (Spec §4.4) |
| mechanics | major | Real `Stop` hook arriving during verification gets overwritten by `turn_active = true` | upheld | Added monotonic `turnEndSeq` map so `submit()` recognizes mid-verify end events and leaves `turn_active = false` (Spec §4.1, §4.3, §4.6) |
| mechanics | major | `idleTurnState` could match a prior turn's `PLANNER_RESPONSE`; 64 KiB slice drops first line even on a record boundary | upheld | Added persisted `turn_transcript_offset` watermark and `\n` boundary check at `start - 1` (Spec §3.4, §4.3) |
| mechanics | major | Busy-pane mid-turn shortcut skips verification | downgraded | Downgraded to minor: `agy` queues mid-turn input locally without writing `USER_INPUT`; documented in Accepted Risks to preserve no-duplicate guarantee |
| mechanics | major | Submit queue validates before waiting; needs revalidation inside lock and after settle pause; rejected tail must not poison next caller | upheld | Added `prev.catch(() => {}).then(...)` and `assertLive()` before paste, after settle pause, and on every poll (Spec §4.3) |
| mechanics | major | Runtime flags persisted by `persistSessions()`; permission prompt skips without resetting idle timer; race on async `hook()` | upheld | Moved runtime state to process-local maps, reset `idleSince` when any precondition fails, and claim `turn_active = false` synchronously before awaiting `hook()` (Spec §4.1, §4.7) |
| mechanics | major | No `turn_active` path for terminal `/keys` Enter or pre-upgrade stuck sessions | upheld | Set `turn_active` and `turn_transcript_offset` on `Enter`/`C-m` in `raw()` (Spec §4.5) and delimited pre-upgrade sessions in Spec §5 |
| mechanics | major | Rare path: delayed real `Stop` after synthetic recovery during next turn | accepted-risk | Rare path per `realism.md` (recorded in Accepted Risks); normal duplicate `Stop` while idle is ignored by `onTurnEnded` (Spec §3.5) |
| mechanics | minor | `submitVerifyTimeoutMs = 0` skips first check | upheld | Changed verification loop to `do { ... } while (Date.now() < deadline)` (Spec §4.3) |
| mechanics | minor | `connectors/contract.js` doesn't enforce optional member types or `submitBaseline`/`submitCheck` pairing | upheld | Added explicit validation in `connectors/contract.js:validate()` and test in `connectors-contract.test.js` (Spec §2, §6) |
| mechanics | minor | Existing test fixtures in `machine/test/service.test.js` need updates for `-d` and static `agy` pane | upheld | Specified both updates in Spec §5 and `makeTemp`/`HOME` isolation in Spec §6 |

### Round 2 — 2026-11-28

**Lanes:** pending launch

**Changed since Round 1:**
- Reduced submit verify timeout to 1 s per attempt (~3.2 s worst case) and raised hub `/submit` timeout to 10 s in `viewer/app/sessions.js:583` (Spec §4.1, §4.2).
- Updated `extractInputBox` and `submitCheck` for live `agy` 1.5.19 behavior (`? for shortcuts` hides when text is in the input box), separated `bound` from `transcriptSize`, added `'inconclusive'` verdict (never re-pastes), added cross-request `hasPendingText` Enter-only resume, and added unbound `[wc:role]` scrollback check (Spec §3.1–3.3, §4.3).
- Added `turn_transcript_offset` watermark and `\n` boundary check to `idleTurnState`, plus `synthetic_ended_size` duplicate-Stop guard in `onTurnEnded` (Spec §3.4, §3.5).
- Moved all transient runtime state (`submitQueues`, `submitting`, `idleSince`, `turnEndSeq`) to process-local `Map`/`Set` on `MachineService`, added `assertLive()` revalidation and `prev.catch(() => {})`, synchronous claim in `pollReadiness()`, `do...while` poll loop, durable `pending_initial` in `checkReady()` with `{ allowStarting: true }`, and `/keys` `Enter`/`C-m` tracking in `raw()` (Spec §4.1, §4.3–4.7).
- Added `connectors/contract.js:validate()` pairing/type check for `submitBaseline`/`submitCheck` and `idleTurnState`, specified `machine/test/service.test.js` fixture updates and live `agy` pane fixtures, and recorded three Accepted Risks (Spec §2, §5, §6, Accepted Risks).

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
- 2026-11-28: Round 1 triaged (21 counted findings resolved + 1 rare-path accepted risk). Verified live `agy` 1.5.19 pane behavior with pasted text (`? for shortcuts` hides while text sits in the input box).

---
slug: agy-stuck-working
status: verifying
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
| 11 | Track `turn_active` and `turn_transcript_offset` on machine session records (persisted in `sessions.json`), while keeping all transient flags (`submitting`, `idleSince`, `pendingPastes`, `submitQueues`, `turnEndSeq`, `readyChecks`, `acceptedSubmits`) in process-local `Map`/`Set`s on `MachineService`. | Survives machine restarts cleanly without ever persisting transient runtime flags to disk. | review-round-1 |
| 12 | Keep worst-case `/submit` verification under ~3.2 s (`submitVerifyTimeoutMs = 1000`, `submitVerifyPollMs = 100`, `submitMaxRetries = 2`) and raise the hub's `/submit` request timeout in `viewer/app/sessions.js:583` to `10_000` ms. | Prevents the hub's default 5 s request timeout from abandoning an in-flight retry that Antigravity subsequently accepts. | review-round-1 |
| 13 | Add an `'inconclusive'` verdict to `submitCheck` (never re-pasting on unreadable pane borders or transcript stat/read errors), and check for an existing pending paste in the input box before pasting on attempt 0 across requests. | Prevents duplicate pastes both within a request and across hub/startup retries. | review-round-1 |
| 14 | Treat `'inconclusive'` as non-retryable (return 200 and mark `turn_active` rather than 503), add per-message `submit_id` idempotency between hub and machine, gate Enter-only resume on `pendingPastes.get(name) === text`, and scope working/idle marker checks strictly to the status footer below the input box. | Eliminates cross-request duplicate pastes after inconclusive checks, lost HTTP replies, or unrelated user terminal drafts, and prevents scrollback text from spoofing footer state. | review-round-2 |

## Spec

```mermaid
flowchart TD
  A["Hub sends message (10s timeout, stable submit_id)"] --> B{"Already accepted submit_id?"}
  B -- yes --> C["Return duplicate ok"]
  B -- no --> D["Capture pane & transcript baseline"]
  D --> E{"Pending paste matches this text?"}
  E -- yes --> F["Send Enter only"]
  E -- no --> G["Paste with -d, pause 50ms, send Enter"]
  F --> H["Poll up to 1s for acceptance"]
  G --> H
  H -- accepted or inconclusive --> I["Mark turn active & return ok"]
  H -- pending-enter, retries left --> F
  H -- dropped, retries left --> G
  H -- retries exhausted --> J["Return 503; hub keeps message queued"]
  I --> K{"Idle prompt + response after watermark for 20s?"}
  K -- yes --> L["Emit synthetic turn-ended"]
  K -- no --> M["Wait for real Stop hook"]
```

### 1. Overview & Boundaries

This change fixes two distinct causes of Antigravity (`agy`) sessions getting stuck as "working" (`turn_ended: false`) while sitting idle at their `>` prompt:

1. **Silent dropped submits (primary root cause):** `machine/service.js:submit()` currently runs `tmux load-buffer`, `tmux paste-buffer -p`, and `tmux send-keys Enter` back-to-back with no delay, leaks the tmux buffer (`-d` missing), and never checks whether Antigravity actually received the input. When Antigravity drops the paste, the hub shifts the queue and marks `turn_ended: false`, deadlocking the session.
2. **Missed `Stop` hooks (safety net):** If Antigravity ever finishes a real turn without delivering its `Stop` hook, `machine/service.js` has no fallback to notice the session is idle and emit `turn-ended`.

**Connector boundary rule:** No file outside `connectors/` may compare `cli` to `'agy'` or reference `agy_conversation_id`, `agy_transcript`, or Antigravity-specific state fields. All Antigravity-specific pane and transcript inspection lives in `connectors/agy/machine.js` and is exposed through three new optional machine-half members declared in `connectors/contract.js` and documented in `connectors/README.md`.

### 2. Connector Contract Additions

Files: `connectors/contract.js`, `connectors/README.md`.

Add three optional machine-half members to `OPTIONAL.machine` in `connectors/contract.js` and document them in `connectors/README.md` under "Optional members with no capability flag":

| Member | Signature | Purpose |
|---|---|---|
| `submitBaseline` | `submitBaseline(session, pane)` returns `{ bound, transcriptSize, wasBusy, wasIdle, inputBox, hasPendingText }` | Captures pre-submit state before `submit()` pastes into tmux. |
| `submitCheck` | `submitCheck(session, pane, baseline, text)` returns `'accepted' \| 'pending-enter' \| 'dropped' \| 'inconclusive'` | Checks after paste + Enter whether the tool accepted the message (`'accepted'`), still holds pasted text in its input box (`'pending-enter'`), cleanly dropped the paste (`'dropped'`), or cannot be determined (`'inconclusive'`, never re-pasted). |
| `idleTurnState` | `idleTurnState(session, pane)` returns `{ state: 'idle-finished', event } \| { state: 'busy' } \| { state: 'unknown' }` | Checks during readiness polling whether a session with an active turn is sitting idle after finishing its turn; when `'idle-finished'`, `event` is the hook event object to pass to `service.hook(session.name, event)`. |

In `connectors/contract.js:validate(manifest, half, mod)`:
- When `half === 'machine'`:
  - If either `'submitBaseline' in mod` or `'submitCheck' in mod`, require both `typeof mod.submitBaseline === 'function'` and `typeof mod.submitCheck === 'function'` (else `fail('submitBaseline/submitCheck')`).
  - If `'idleTurnState' in mod`, require `typeof mod.idleTurnState === 'function'` (else `fail('idleTurnState')`).

No manifest capability flag is added and no changes to `connectors/registry.json` are required.

### 3. Antigravity Connector Implementation (`connectors/agy/machine.js`)

Live `agy` 1.5.19 pane observations (captured in fixtures under `machine/test/fixtures/agy/`):
- **Idle empty prompt:** Shows `? for shortcuts` in the status footer below the lower `─{20,}` rule, no `esc to cancel`, and between the last two horizontal `─{20,}` rules shows either `>` (empty) or `> Auto mode: ...` (placeholder on a fresh screen).
- **Pasted text sitting in the input box (waiting for Enter):** Antigravity **hides** `? for shortcuts` while text is in the input box, does **not** show `esc to cancel`, and shows the pasted text between the last two `─{20,}` rules.
- **Working turn:** Shows `esc to cancel` in the status footer below the lower `─{20,}` rule (no `? for shortcuts`).
- **Permission prompt:** Shows `Requesting permission for:` and `Run this command?` (`promptText(pane)`).

Implement `submitBaseline`, `submitCheck`, and `idleTurnState` on `connectors/agy/machine.js`, using these internal helpers:

#### 3.1 Input-box & status-footer helpers
- `extractInputBox(pane)`:
  - Split `pane` into lines.
  - Scan upward from the last line for the last two horizontal separator rules matching `/^─{20,}\s*$/` (after trimming trailing whitespace): `bottomIdx` (lower rule) and `topIdx` (upper rule, `topIdx < bottomIdx`). Do **not** require `? for shortcuts` below `bottomIdx`.
  - Join the lines strictly between `topIdx` and `bottomIdx` with `\n`, strip a single leading `>` (and optional single space) from the first line, and trim whitespace.
  - Extract `footer`: the lines strictly after `bottomIdx`, joined with `\n`.
  - Return `{ box, topIdx, bottomIdx, footer }` (or `null` if two borders cannot be found).
- `footerText(pane, extracted)`: if `extracted` is non-null, return `extracted.footer`; otherwise return the last 3 non-empty lines of `pane` joined with `\n`.
- `isWorkingPane(pane, extracted)`: `footerText(pane, extracted).includes('esc to cancel') || module.exports.promptText(pane)`.
- `isIdleFooter(pane, extracted)`: `footerText(pane, extracted).includes('? for shortcuts') && !isWorkingPane(pane, extracted) && !onboarding.some(s => pane.includes(s))`.
- `isEmptyOrPlaceholder(box)`: returns `true` when `box === '' || /^Auto mode:/i.test(box)`.

#### 3.2 `submitBaseline(session, pane)`
- Clear any module-local duplicate-Stop watermark for `session.name` (`syntheticEndedSize.delete(session.name)`).
- `bound`: `Boolean(session.source_transcript)`.
- `transcriptSize`: if `bound`, read `fs.statSync(session.source_transcript).size` (catching any error as `null`); else `null`.
- `extracted`: `extractInputBox(pane)`.
- `wasBusy`: `isWorkingPane(pane, extracted)` (requires positive working/permission evidence in the footer; an unrecognized pane sets `wasBusy: false`).
- `wasIdle`: `isIdleFooter(pane, extracted)`.
- `inputBox`: `extracted ? extracted.box : null`.
- `hasPendingText`: `!wasBusy && extracted !== null && !isEmptyOrPlaceholder(extracted.box)`.
- Return `{ bound, transcriptSize, wasBusy, wasIdle, inputBox, hasPendingText }`.

#### 3.3 `submitCheck(session, pane, baseline, text)`
Evaluate in this exact order:
1. **Bound transcript acceptance check:**
   - Let `transcriptReadable = true`.
   - If `baseline.bound`:
     - If `baseline.transcriptSize === null`: set `transcriptReadable = false`.
     - Else stat `session.source_transcript` inside `try/catch`. On stat error or if `stat.size < baseline.transcriptSize`, set `transcriptReadable = false`.
     - Else if `stat.size > baseline.transcriptSize`: read bytes `[baseline.transcriptSize, stat.size]` inside `try/catch` (on read error, set `transcriptReadable = false`). Split by `\n` and parse each non-empty line with `JSON.parse` (ignoring incomplete trailing lines). If any parsed row has `row?.type === 'USER_INPUT'`, return `'accepted'`.
2. **First-turn binding check:**
   - If `!baseline.bound && session.source_transcript`: return `'accepted'` (the first turn already finished and bound its transcript).
3. **Mid-turn submit (`baseline.wasBusy`):**
   - Only when `baseline.wasBusy === true` (positive footer evidence that a turn was already running before submit, e.g. **Send now** mid-turn), return `'accepted'` immediately (never re-paste into an already-running turn).
4. **Pane working / permission check:**
   - Let `extracted = extractInputBox(pane)`.
   - If `isWorkingPane(pane, extracted)`, return `'accepted'`.
5. **Unbound first-turn scrollback check:**
   - If `!baseline.bound && typeof text === 'string' && text.startsWith('[wc:role]') && extracted !== null`:
     - If lines above `extracted.topIdx` contain `> [wc:role]`, return `'accepted'` (guards against a quick first turn finishing before the first capture).
6. **Input-box check:**
   - If `extracted === null`: return `'inconclusive'` (borders unreadable; never re-paste).
   - If `!isEmptyOrPlaceholder(extracted.box) && (baseline.hasPendingText || extracted.box !== baseline.inputBox)`: return `'pending-enter'` (pasted text is sitting in the input box waiting for `Enter`).
7. **Dropped check:**
   - Only when `isIdleFooter(pane, extracted)` AND `isEmptyOrPlaceholder(extracted.box)` AND `(!baseline.bound || transcriptReadable)`: return `'dropped'`.
8. **Fallback:** return `'inconclusive'` (never re-paste when uncertain).

#### 3.4 `idleTurnState(session, pane)`
- Only applies when `session.agy_conversation_id && session.source_transcript`. Otherwise return `{ state: 'unknown' }`.
- Let `extracted = extractInputBox(pane)`.
- If `isWorkingPane(pane, extracted) || !isIdleFooter(pane, extracted)`, return `{ state: 'busy' }`.
- If `extracted === null || !isEmptyOrPlaceholder(extracted.box)`, return `{ state: 'unknown' }`.
- Inspect `session.source_transcript` from the active turn's watermark `watermark = Number.isInteger(session.turn_transcript_offset) && session.turn_transcript_offset >= 0 ? session.turn_transcript_offset : 0`:
  - Stat `session.source_transcript` (on error → `{ state: 'unknown' }`).
  - If `stat.size <= watermark`, return `{ state: 'busy' }` (no new bytes since this turn was submitted).
  - Read forward from `watermark` to `stat.size` in 64 KiB chunks (closing the file handle in `finally`; on read error → `{ state: 'unknown' }`), carrying a leftover line buffer across chunk boundaries so arbitrarily long `PLANNER_RESPONSE` rows (> 64 KiB) are parsed in full.
  - Parse each complete non-empty line with `JSON.parse` (ignoring malformed lines) and track `sawUserInput` and `lastType` across rows with `type === 'USER_INPUT' || type === 'PLANNER_RESPONSE'`.
  - If `sawUserInput === true && lastType === 'PLANNER_RESPONSE'`, return:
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
- Keep module-local `const syntheticEndedSize = new Map()` inside `connectors/agy/machine.js` (never stored on `session` or touched by `machine/service.js`).
- Keep existing first-turn `[wc:role]` binding and `agy_conversation_id` check unchanged.
- When `event.synthetic` is truthy: record `syntheticEndedSize.set(session.name, statSize(session.source_transcript))` (best-effort `statSync().size` or `null`).
- When `!event.synthetic` (a real `Stop` hook): if `syntheticEndedSize.has(session.name)`:
  - Let `expected = syntheticEndedSize.get(session.name)` and `current = statSize(session.source_transcript)`.
  - Clear `syntheticEndedSize.delete(session.name)`.
  - If `session.turn_active === false && expected != null && current === expected`, return `{ ignored: true }`.
  - Otherwise accept normally.

### 4. Machine Service & Hub Changes (`machine/service.js`, `viewer/app/sessions.js`)

#### 4.1 Constructor Timing Options & Process-Local Maps (`machine/service.js`)
Accept optional timing overrides on `MachineService` constructor:
- `pasteSettleMs = 50`
- `submitVerifyTimeoutMs = 1000`
- `submitVerifyPollMs = 100`
- `submitMaxRetries = 2` (3 total attempts; worst-case submit ~3.2 s)
- `idleTurnGraceMs = 20_000`

Store all transient runtime state in process-local `Map`/`Set`s on `MachineService` (never on `session` objects serialized by `persistSessions()`):
- `this.submitQueues = new Map()` (per-session promise tail)
- `this.submitting = new Set()` (session names currently inside `submit()`)
- `this.idleSince = new Map()` (session name → `Date.now()` when continuous idle began)
- `this.turnEndSeq = new Map()` (session name → monotonic counter incremented on every non-ignored turn end/fail/limit in `hook()`)
- `this.pendingPastes = new Map()` (session name → exact `text` left in input box by a previous failed submit attempt)
- `this.readyChecks = new Set()` (session names currently running `checkReady()`)
- `this.acceptedSubmits = new Map()` (session name → bounded `Set` of up to 20 recently accepted `submit_id`s)

Clean up per-session map/set entries in `stop(name)` / `stopFatal(session)`.

#### 4.2 Hub `/submit` Timeout & `submit_id` (`viewer/app/sessions.js`)
In `viewer/app/sessions.js:deliver()` (`viewer/app/sessions.js:567-588`):
- Stamp `next.submit_id ||= crypto.randomUUID()` on the queue entry (persisted via `hub.save(thread)` if delivery fails, so retries send the exact same `submit_id`).
- Pass `{ text: submitted, submit_id: next.submit_id }` and an explicit `10_000` ms timeout to `hub.call(thread.machine, \`/v1/sessions/\${encodeURIComponent(target.name)}/submit\`, 'POST', { text: submitted, submit_id: next.submit_id }, 10_000)`.
- In `machine/service.js` route handler (`/v1/sessions/:name/submit`, `machine/service.js:2357`), pass `input.submit_id` into `this.submit(name, input.text, { submitId: input.submit_id })`.

#### 4.3 Hardened `submit(name, text, { allowStarting = false, submitId = null } = {})` (`machine/service.js`)
1. Quick pre-check `this.managed(name)` (throws 404 if unknown).
2. Serialize per session on `this.submitQueues`:
   ```js
   const prev = this.submitQueues.get(name) || Promise.resolve();
   const next = prev.catch(() => {}).then(() => this.runSubmit(name, text, { allowStarting, submitId }));
   this.submitQueues.set(name, next);
   try { return await next; } finally { if (this.submitQueues.get(name) === next) this.submitQueues.delete(name); }
   ```
3. Inside `runSubmit(name, text, { allowStarting, submitId })`:
   - Helper `assertLive()`: verifies `this.sessions[name] === session && !session.end_reason && (allowStarting ? (session.status === 'starting' || session.status === 'stuck') : session.status === 'ready')`; throws 409 otherwise.
   - Call `assertLive()`.
   - **Idempotency check:** if `submitId && this.acceptedSubmits.get(name)?.has(submitId)`, return `{ ok: true, duplicate: true }` immediately without touching tmux.
   - Helper `recordAccepted()`: if `submitId`, add `submitId` to `this.acceptedSubmits.get(name)` (creating the `Set` if needed and evicting the oldest entry if size > 20).
   - Add `name` to `this.submitting` and `this.idleSince.delete(name)` (removed from `this.submitting` in `finally`).
   - Helper `pasteAndEnter()`:
     - `assertLive()`.
     - Load uniquely named tmux buffer `wc-${crypto.randomUUID()}` via `load-buffer -b <buffer> -`. Throw 409 on failure.
     - Paste with `-d`: `paste-buffer -p -d -b <buffer> -t <name>`. If `!pasted.ok`, run `delete-buffer -b <buffer>` and throw 409 without sending `Enter`.
     - If `this.pasteSettleMs > 0`, sleep `this.pasteSettleMs` ms and call `assertLive()`.
     - Send `Enter`: `send-keys -t <name> Enter`. If `!enter.ok`, record `this.pendingPastes.set(name, text)` (because paste succeeded!) and throw 409.
   - Record `const endSeqBefore = this.turnEndSeq.get(name) || 0;`.
   - If the connector does **not** define both `submitBaseline` and `submitCheck`:
     - Run `await pasteAndEnter()`.
     - `this.pendingPastes.delete(name)`.
     - If `adapters[session.cli]?.retryStartupEnter`, call `this.retryPiStartupEnter(session)`.
     - `recordAccepted()`.
     - If `(this.turnEndSeq.get(name) || 0) === endSeqBefore`, set `session.turn_active = true`, and `await this.persistSessions()`.
     - Return `{ ok: true }`.
   - If the connector **does** define `submitBaseline` and `submitCheck`:
     - Capture pre-submit pane (`this.pane(name)`) and `baseline = adapter.submitBaseline(session, prePane)`.
     - If `!baseline.hasPendingText`, `this.pendingPastes.delete(name)`.
     - Let `verdict = 'inconclusive'`.
     - Attempt loop (`attempt = 0` to `this.submitMaxRetries`, inclusive):
       - On `attempt === 0`:
         - If `baseline.hasPendingText && this.pendingPastes.get(name) === text`: send `Enter` only (`send-keys -t <name> Enter`, throwing 409 on failure) — resumes **only** a pending paste that wheelchair itself left for this exact message, never an unrelated user draft!
         - Else: run `await pasteAndEnter()` (preserving existing wheelchair behavior if an unrelated draft happens to sit in the raw terminal).
       - Verification poll (`const deadline = Date.now() + this.submitVerifyTimeoutMs;`):
         - `do { ... } while (Date.now() < deadline)` (always runs at least once, even when `submitVerifyTimeoutMs === 0`):
           - `assertLive()`.
           - If `(this.turnEndSeq.get(name) || 0) !== endSeqBefore`: `verdict = 'accepted'`; break.
           - Capture pane (`this.pane(name)`).
           - `verdict = adapter.submitCheck(session, pane, baseline, text)`.
           - If `verdict === 'accepted'`, break.
           - If `Date.now() < deadline`, sleep `Math.min(this.submitVerifyPollMs, deadline - Date.now())` ms.
       - If `verdict === 'accepted'` or `verdict === 'inconclusive'`:
         - (`'inconclusive'` never re-pastes and never returns 503, preventing the hub from re-pasting a potentially accepted turn; real `Stop` or `idleTurnState` will settle the turn.)
         - `this.pendingPastes.delete(name)`.
         - `recordAccepted()`.
         - Only if `(this.turnEndSeq.get(name) || 0) === endSeqBefore`:
           - Set `session.turn_active = true`.
           - Set `session.turn_transcript_offset = baseline.transcriptSize ?? 0`.
           - `await this.persistSessions()`.
         - Return `{ ok: true }`.
       - If `attempt < this.submitMaxRetries`:
         - If `verdict === 'pending-enter'`: `assertLive()`, send `Enter` only (`send-keys -t <name> Enter`, throwing 409 on failure).
         - Else if `verdict === 'dropped'`: run `await pasteAndEnter()`.
     - Loop exited with confirmed `'dropped'` or `'pending-enter'` after all retries:
       - If `verdict === 'pending-enter'`, record `this.pendingPastes.set(name, text)` so the next retry resumes with `Enter`-only; else `this.pendingPastes.delete(name)`.
       - Do **not** set `session.turn_active = true`.
       - Throw `Object.assign(new Error('session did not accept submitted message'), { status: 503 })`.

#### 4.4 Durable Serialized Startup Submission in `checkReady(session)` (`machine/service.js`)
In `checkReady(session)` (`machine/service.js:1253-1285`):
- Guard against concurrent `pollTrust` (500 ms) and `pollReadiness` (2 s) overlap with `this.readyChecks`:
  - If `this.readyChecks.has(session.name)`, return `false`.
  - Add `session.name` to `this.readyChecks` and remove in `finally`.
- When `this.readyText(session, pane) || (session.pending_initial && this.pendingPastes.get(session.name) === session.pending_initial)`:
  - If `session.pending_initial`:
    - Call `await this.submit(session.name, session.pending_initial, { allowStarting: true })` **before** setting `session.status = 'ready'` or clearing `session.pending_initial`.
    - Wrap in `try/catch`: if `submit()` throws, leave `session.pending_initial` and `session.status` (`'starting'` / `'stuck'`) untouched and fall through to the existing 30-second stuck check (`age >= 30_000`) below.
    - On success: clear `session.pending_initial = ''`.
  - Set `session.status = 'ready'`, `session.ready_at = new Date().toISOString()`, `await this.persistSessions()`, and emit `'ready'` as before.

#### 4.5 Terminal `/keys` Submissions in `raw(name, keys)` (`machine/service.js`)
In `raw(name, keys)` (`machine/service.js:1346`):
- Before calling `send-keys`, if `(keys === 'Enter' || keys === 'C-m') && session.status === 'ready' && adapters[session.cli]?.idleTurnState && adapters[session.cli]?.submitBaseline`:
  - Capture `let pre = null; try { pre = adapters[session.cli].submitBaseline(session, this.pane(name)); } catch {}`.
- Run `send-keys`.
- After `send-keys` succeeds, if `pre?.hasPendingText`:
  - Set `session.turn_active = true`, `session.turn_transcript_offset = pre.transcriptSize ?? 0`, `this.idleSince.delete(name)`, and `this.persistSessions().catch(() => {})`.
- Empty `Enter` / menu `Enter` (`!pre?.hasPendingText`) does **not** set `turn_active = true`.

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

- **Hub behavior (`viewer/app/sessions.js`):** `deliver()` (`viewer/app/sessions.js:583`) stamps `next.submit_id ||= crypto.randomUUID()`, sends `{ text: submitted, submit_id: next.submit_id }`, and raises the `/submit` request timeout to `10_000` ms. Note that `deliver()` holds the per-thread lock while waiting on `/submit` (~150 ms normally, up to ~3.2 s on a 3-attempt failure). Queue retry and `turn-ended` handling in `viewer/app/sessions.js` remain unchanged.
- **Existing fixture updates (`machine/test/service.test.js`):**
  - Update line 231's assertion from `/paste-buffer -p -b .* -t wc-t-lead/` to `/paste-buffer -p -d -b .* -t wc-t-lead/`.
  - Update line 1385's static Antigravity startup test (`Antigravity start, prompt polling, status and login completion`) so its fake tmux transitions the pane (e.g. showing `esc to cancel` in the footer after `send-keys ... Enter`) so startup submission verifies cleanly under `submitCheck`.
- **Real Antigravity pane fixtures:** Add captured live Antigravity pane fixtures under `machine/test/fixtures/agy/` for working (`esc to cancel` in footer) and pasted-text-in-box (hidden `? for shortcuts`), and use them in tests.

### 6. Validation Commands

Targeted commands covering all changed areas (full run is owned by the pusher per `AGENTS.md`):

- `node --test machine/test/connectors-contract.test.js`
- `node --test machine/test/name-guard.test.js`
- `node --test machine/test/service.test.js`
- `node --test machine/test/agy-submit-recovery.test.js`
- `node --test viewer/test/app-hub.test.js`

New test file `machine/test/agy-submit-recovery.test.js` (using `test-support/run-dir.js` `makeTemp` and `withEnv({ HOME: root })` for any Antigravity launch so real `~/.gemini/config/hooks.json` is never touched) must cover:
1. `paste-buffer -p -d` deletes the temp buffer on success; failed `paste-buffer` calls `delete-buffer` and never sends `Enter`; failed `send-keys Enter` after paste records `pendingPastes`.
2. `submit()` succeeds on `esc to cancel` footer fixture (and ignores `esc to cancel` appearing only in scrollback above the input box), on `USER_INPUT` appended to `source_transcript` (including fast-turn case already back at `? for shortcuts`), and when a real `turn-ended` hook arrives during verification (leaving `turn_active === false`).
3. `submit()` retries `Enter` only (no second `paste-buffer`) when pasted text sits in the `>` box (using the live pasted-text fixture with `? for shortcuts` hidden), resumes a pending paste with `Enter`-only across a subsequent `/submit` request for the **same** text, and does **not** send `Enter`-only on an unrelated user draft.
4. `submit()` re-pastes and retries when the input box stays empty/placeholder and transcript does not grow (`dropped`), succeeding on retry; returns 503 when all retries end in confirmed `'dropped'` or `'pending-enter'`.
5. `submit()` returns 200 (non-retryable, no re-paste) on `'inconclusive'` (unreadable borders, `statSync` failure, `stat.size < baseline.transcriptSize`, or read error on a bound transcript); `submitVerifyTimeoutMs: 0` still executes at least one check per attempt; repeating a previously accepted `submit_id` returns `{ ok: true, duplicate: true }` without touching tmux.
6. `checkReady()` serializes overlapping calls, keeps `pending_initial` and `status: 'starting'` when initial submit fails, resumes a pending initial paste even when `? for shortcuts` is hidden, transitions to `'stuck'` after 30 s if startup submit keeps failing, and can still recover from `'stuck'` when `allowStarting` is true.
7. Mid-turn `submit()` (positive `wasBusy` footer evidence) pastes once and returns without looping; an unrecognized baseline (`wasBusy: false`) does not take the mid-turn shortcut; concurrent `submit()` calls serialize cleanly and a failed submit does not poison the next caller.
8. `raw()` on `Enter`/`C-m` sets `turn_active` only when `hasPendingText` is true, and leaves `turn_active` false on an empty `Enter`.
9. `pollReadiness()` emits synthetic `turn-ended` after `idleTurnGraceMs` of continuous idle prompt + `USER_INPUT` and `PLANNER_RESPONSE` (including a `PLANNER_RESPONSE` > 64 KiB) after `turn_transcript_offset`, ignores a subsequent duplicate real `Stop` at the same transcript size, and does **not** emit when: (a) footer shows `esc to cancel`, (b) transcript only has an older turn's `PLANNER_RESPONSE` before `turn_transcript_offset`, (c) transcript ends in `USER_INPUT` with no `PLANNER_RESPONSE`, (d) input box has non-placeholder text, (e) permission prompt is open (and resets idle timer), (f) submit is in progress, or (g) idle duration is below `idleTurnGraceMs`.
10. `connectors/contract.js` unit test in `machine/test/connectors-contract.test.js` verifying `submitBaseline`/`submitCheck` pairing and `idleTurnState` function type check.
11. Hub `viewer/test/app-hub.test.js` test confirming `deliver()` sends a stable `submit_id` across retries of a failed `/submit`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Missed `Stop` hook on the very first `[wc:role]` turn before `agy_conversation_id` and `source_transcript` are bound cannot be auto-recovered by `idleTurnState`. | Antigravity only exposes its conversation ID and transcript path in the `Stop` hook payload (0 missed `Stop` hooks observed across 21 live sessions); the first turn's submit itself is still verified via pane/scrollback. | review-round-1 |
| Mid-turn **Send now** submits while Antigravity is actively working (`esc to cancel` in footer) paste once with the 50 ms settle pause and do not retry. | Antigravity queues mid-turn input locally without immediately writing `USER_INPUT` to the transcript; retrying a paste mid-turn would risk duplicating an accepted message. | review-round-1 |
| A real `Stop` hook delayed by >20 s arriving *after* synthetic recovery already closed that turn AND a subsequent turn has already started could end the new turn early. | Rare path per `realism.md`: requires both a >20 s hung `Stop` hook and a queued turn starting before it arrives. A duplicate `Stop` arriving while no new turn has started is ignored by `onTurnEnded`. | review-round-1 |
| Sessions already stuck with `turn_active === undefined` before upgrading the machine service require a manual **Send now** or restart to clear once; all turns submitted after upgrade are tracked. | One-time upgrade transition cost for already-wedged sessions; avoids guessing whether an unknown pre-upgrade session is mid-turn. | review-round-3 |
| A real drop coinciding with an unreadable transcript or malformed pane borders (`'inconclusive'`) returns 200 and will not auto-recover via `idleTurnState` because no `USER_INPUT`/`PLANNER_RESPONSE` was written. | Rare path per `realism.md`: requires both a dropped paste and an unreadable transcript/screen at the same moment on a healthy machine; returning 200 preserves the no-duplicate guarantee. | review-round-3 |
| A lost localhost HTTP reply on `/submit` followed by `turn-ended` before retry, or a hub/machine restart inside the sub-second window between Antigravity accepting a paste and `hub.save()`, or a `tmux capture-pane` / retry `send-keys Enter` failure on a live session right after paste succeeded. | Rare paths per `realism.md`: each requires a localhost transport drop, a sub-second mid-request restart, or tmux failing mid-operation on a healthy machine. | review-round-3 |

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
| intent | minor | Unresolved "Wait —" question in Spec §5 about duplicate `Stop` hook | upheld | Removed prose question, added duplicate-Stop guard in `onTurnEnded` (Spec §3.5), recorded delayed-during-next-turn race in Accepted Risks |
| intent | minor | `_submitting` persisted on `session` object by `persistSessions()` | upheld | Moved all runtime flags to process-local `Map`/`Set` on `MachineService` (Spec §4.1; Decision 11) |
| intent | minor | `deliver()` holds per-thread lock during `/submit`, contradicting "nothing in sessions.js affected" | upheld | Updated Spec §5 to document the 10 s timeout and thread-lock wait |
| mechanics | blocking | Submit loop exceeds hub 5 s timeout | upheld | Same fix as intent blocking finding (Spec §4.1, §4.2) |
| mechanics | blocking | First turn missed `Stop` and quick first-turn double-paste | upheld | Added unbound `[wc:role]` scrollback check in `submitCheck` (Spec §3.3 step 5) and documented first-turn missed-Stop exclusion in Accepted Risks |
| mechanics | blocking | Pending paste can be double-pasted across requests | upheld | Added `hasPendingText` pre-submit check so attempt 0 sends `Enter`-only when pasted text is already in the box (Spec §3.2, §4.3; Decision 13) |
| mechanics | blocking | `transcriptSize: null` conflates stat failure with unbound session; unreadable box/transcript falls through to `'dropped'` | upheld | Separated `bound` boolean from `transcriptSize` and added `'inconclusive'` verdict (Spec §3.2, §3.3) |
| mechanics | major | `checkReady()` clears `pending_initial` before acceptance; 30 s stuck check never reached on repeated submit failure | upheld | Keep `status: 'starting'` and `pending_initial` until `submit(..., { allowStarting: true })` succeeds; fall through to 30 s stuck check on error (Spec §4.4) |
| mechanics | major | Real `Stop` hook arriving during verification gets overwritten by `turn_active = true` | upheld | Added monotonic `turnEndSeq` map so `submit()` recognizes mid-verify end events and leaves `turn_active = false` (Spec §4.1, §4.3, §4.6) |
| mechanics | major | `idleTurnState` could match a prior turn's `PLANNER_RESPONSE`; 64 KiB slice drops first line even on a record boundary | upheld | Added persisted `turn_transcript_offset` watermark (Spec §3.4, §4.3) |
| mechanics | major | Busy-pane mid-turn shortcut skips verification | downgraded | Downgraded to minor: `agy` queues mid-turn input locally without writing `USER_INPUT`; documented in Accepted Risks to preserve no-duplicate guarantee |
| mechanics | major | Submit queue validates before waiting; needs revalidation inside lock and after settle pause; rejected tail must not poison next caller | upheld | Added `prev.catch(() => {}).then(...)` and `assertLive()` before paste, after settle pause, and on every poll (Spec §4.3) |
| mechanics | major | Runtime flags persisted by `persistSessions()`; permission prompt skips without resetting idle timer; race on async `hook()` | upheld | Moved runtime state to process-local maps, reset `idleSince` when any precondition fails, and claim `turn_active = false` synchronously before awaiting `hook()` (Spec §4.1, §4.7) |
| mechanics | major | No `turn_active` path for terminal `/keys` Enter or pre-upgrade stuck sessions | upheld | Set `turn_active` and `turn_transcript_offset` on `Enter`/`C-m` in `raw()` (Spec §4.5) and delimited pre-upgrade sessions in Spec §5 |
| mechanics | major | Rare path: delayed real `Stop` after synthetic recovery during next turn | accepted-risk | Rare path per `realism.md` (recorded in Accepted Risks); normal duplicate `Stop` while idle is ignored by `onTurnEnded` (Spec §3.5) |
| mechanics | minor | `submitVerifyTimeoutMs = 0` skips first check | upheld | Changed verification loop to `do { ... } while (Date.now() < deadline)` (Spec §4.3) |
| mechanics | minor | `connectors/contract.js` doesn't enforce optional member types or `submitBaseline`/`submitCheck` pairing | upheld | Added explicit validation in `connectors/contract.js:validate()` and test in `connectors-contract.test.js` (Spec §2, §6) |
| mechanics | minor | Existing test fixtures in `machine/test/service.test.js` need updates for `-d` and static `agy` pane | upheld | Specified both updates in Spec §5 and `makeTemp`/`HOME` isolation in Spec §6 |

### Round 2 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:** See Round 1 resolutions above.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `'inconclusive'` throwing 503 causes hub to resend 5 s later and potentially double-paste | upheld | Treat `'inconclusive'` as non-retryable 200 (never 503); settle via real `Stop` or `idleTurnState` (Spec §4.3; Decision 14) |
| intent | minor | Loose wording in §4.5 (`raw()`) and empty Enter marking turn active | upheld | Specified exact `submitBaseline(session, this.pane(name))` call before `send-keys`, setting `turn_active` only when `pre?.hasPendingText` (Spec §4.5) |
| intent | minor | `synthetic_ended_size` stored on `session` and cleared in generic `machine/service.js` | upheld | Moved `syntheticEndedSize` to a module-local `Map` inside `connectors/agy/machine.js`, cleared in `submitBaseline` and `onTurnEnded` (Spec §3.2, §3.5) |
| intent | minor | `working` computed in §3.2 and recomputed in §3.3 | upheld | Returned `wasBusy` in `submitBaseline` and reused it in `submitCheck` (Spec §3.2, §3.3) |
| mechanics | blocking | Attempt 0 sends any existing terminal draft with Enter and could acknowledge a different queued message | upheld | Gated attempt-0 Enter-only resume on `this.pendingPastes.get(name) === text` (Spec §4.1, §4.3; Decision 14) |
| mechanics | blocking | Accepted submit can be double-pasted after lost HTTP reply or inconclusive verification | upheld | Added `submit_id` idempotency (`viewer/app/sessions.js` + `acceptedSubmits` map in `MachineService`) and made `'inconclusive'` return 200 (Spec §4.2, §4.3; Decision 14) |
| mechanics | blocking | Unrecognized baseline treated as busy; `esc to cancel` searched across whole pane instead of footer | upheld | Scoped `isWorkingPane`/`isIdleFooter` strictly to footer below `bottomIdx` (or last 3 lines) and required positive `baseline.wasBusy` for mid-turn shortcut (Spec §3.1–3.3; Decision 14) |
| mechanics | major | Failed startup submit can strand `pending_initial` (hidden `? for shortcuts`, `stuck` rejected by `allowStarting`, overlapping 500 ms/2 s polls) | upheld | Serialized `checkReady` with `readyChecks` set, allowed `status === 'stuck'` under `allowStarting`, and matched `pendingPastes.get(name) === session.pending_initial` in `checkReady` (Spec §4.3, §4.4) |
| mechanics | major | Empty Enter in `/keys` marks `turn_active` with no `USER_INPUT` | upheld | Only set `turn_active` in `raw()` when `pre?.hasPendingText` is true (Spec §4.5) |
| mechanics | major | Final `PLANNER_RESPONSE` > 64 KiB cut at start of 64 KiB slice and discarded | upheld | Stream-read forward from `watermark` to `stat.size` in 64 KiB chunks with a leftover-line buffer so arbitrarily large `PLANNER_RESPONSE` rows parse in full (Spec §3.4) |
| mechanics | minor | Bound transcript check left byte-read errors and `stat.size < baseline.transcriptSize` undefined | upheld | Explicitly handled both by setting `transcriptReadable = false` (falling through to `'inconclusive'`) and added test coverage (Spec §3.3, §6) |

### Round 3 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Made `'inconclusive'` return 200 (non-retryable) and added per-message `submit_id` idempotency (`viewer/app/sessions.js:deliver` + `MachineService.acceptedSubmits` map) so lost HTTP replies or inconclusive checks never double-paste (Spec §4.1–4.3, §5, §6; Decision 14).
- Gated attempt-0 Enter-only resume on `this.pendingPastes.get(name) === text` so unrelated user terminal drafts are never submitted by a queued message (Spec §4.1, §4.3).
- Scoped `isWorkingPane` and `isIdleFooter` to the status footer below the input box (`footerText`) and required positive `baseline.wasBusy` for the mid-turn shortcut (Spec §3.1–3.3).
- Serialized `checkReady()` with `readyChecks`, allowed `status === 'stuck'` under `allowStarting`, and matched `pendingPastes.get(name) === session.pending_initial` when `? for shortcuts` is hidden (Spec §4.3, §4.4).
- Restricted `raw()` `Enter`/`C-m` `turn_active` tracking to `pre?.hasPendingText` via an explicit `submitBaseline(session, this.pane(name))` call before `send-keys` (Spec §4.5).
- Streamed `idleTurnState` transcript reads forward from `watermark` in 64 KiB chunks with a line buffer so `PLANNER_RESPONSE` rows > 64 KiB parse in full (Spec §3.4).
- Moved `syntheticEndedSize` to a module-local `Map` in `connectors/agy/machine.js` and explicitly handled `stat.size < baseline.transcriptSize` and byte-read errors in `submitCheck` (Spec §3.2, §3.3, §3.5).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `'inconclusive'` returning 200 on a real drop deadlocks because `idleTurnState` requires `USER_INPUT` + `PLANNER_RESPONSE` | accepted-risk | Rare path per `realism.md` (requires dropped paste + unreadable transcript/borders simultaneously); recorded in Accepted Risks |
| intent | minor | Unrelated terminal draft still gets appended to on attempt 0 `pasteAndEnter()` | upheld | Clarified in Spec §4.3 that this preserves existing wheelchair behavior while never sending Enter-only on an unrelated draft |
| intent | minor | Pre-upgrade stuck sessions better listed in Accepted Risks than §5 prose | upheld | Moved to Accepted Risks |
| mechanics | blocking | Lost HTTP reply + `turn-ended` before retry + `submit_id` duplicate return sets `turn_ended = false` again | accepted-risk | Rare path per `realism.md` (requires lost localhost HTTP reply after 200 + turn ending before retry); recorded in Accepted Risks |
| mechanics | blocking | Returning 200 on `'inconclusive'` on a real drop deadlocks | accepted-risk | Rare path per `realism.md` (same as intent major finding); recorded in Accepted Risks |
| mechanics | blocking | Unrelated terminal draft gets submitted with queued text on attempt 0 `pasteAndEnter()` | downgraded | Downgraded to minor: pre-existing tmux behavior across all CLIs, not a regression, and normal app use does not leave drafts in managed tmux panes; clarified in Spec §4.3 |
| mechanics | major | `this.pane()` throwing after Enter bypasses `'inconclusive'` before recording `submit_id` | accepted-risk | Rare path per `realism.md` (requires tmux capture-pane to fail on a live session right after paste+Enter succeeded); recorded in Accepted Risks |
| mechanics | major | Failed `send-keys Enter` on Enter-only retry throws before `pendingPastes.set()` | accepted-risk | Rare path per `realism.md` (requires tmux send-keys to fail on a live session right after paste+first Enter succeeded); recorded in Accepted Risks |
| mechanics | major | `submit_id` not persisted across hub/machine restart mid-HTTP-request | accepted-risk | Rare path per `realism.md` (requires restart inside sub-second window between paste and `hub.save()`); recorded in Accepted Risks |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Connector contract, README, Antigravity `submitBaseline`/`submitCheck`/`idleTurnState` + duplicate-Stop guard, live fixtures, contract unit test | `connectors/contract.js`, `connectors/README.md`, `connectors/agy/machine.js`, `machine/test/connectors-contract.test.js`, `machine/test/fixtures/agy/{working,pasted-pending}.txt`, `machine/test/fixtures/agy/README.md` | standard / gpt-6.1-terra | `wc-4d34a3580cd0-worker` | `node --test machine/test/connectors-contract.test.js` && `node --test machine/test/name-guard.test.js` | done |
| T2 | Hub `/submit` stable `submit_id` and 10 s timeout + retry test | `viewer/app/sessions.js`, `viewer/test/app-hub.test.js` | standard / gpt-6.1-terra | `wc-4d34a3580cd0-worker-2` | `node --test viewer/test/app-hub.test.js` && `node --test machine/test/name-guard.test.js` | done |
| T3 | `tricky` Machine service hardened `submit()`, durable `checkReady()`, `raw()` Enter tracking, `hook()` `turn_active`/`turnEndSeq`, `pollReadiness()` idle recovery, `service.test.js` fixture updates, and `agy-submit-recovery.test.js` | `machine/service.js`, `machine/test/service.test.js`, `machine/test/agy-submit-recovery.test.js` | standard / gpt-6.1-terra | `wc-4d34a3580cd0-worker-3` | `node --test machine/test/connectors-contract.test.js` && `node --test machine/test/name-guard.test.js` && `node --test machine/test/service.test.js` && `node --test machine/test/agy-submit-recovery.test.js` | done |
| T4 | Add remaining Spec §6 edge-case tests (bound transcript read error, unrecognized baseline, unbound `[wc:role]` scrollback, HTTP `/submit` resume + duplicate `submit_id`) | `machine/test/agy-submit-recovery.test.js` | light / gpt-6-luna | `wc-4d34a3580cd0-worker-4` | `node --test machine/test/agy-submit-recovery.test.js` && `node --test machine/test/name-guard.test.js` | done |

## Log

- 2026-11-28: Mapper finished (`7f1f09ef`), wrote `docs/maps/session-submit-turns.md`, `docs/maps/agy-turn-contract.md`, and `docs/plans/agy-stuck-working/MAP.md`. Checked `session leads`: only `1934178a609d` ("Theme support for the graph viewer") is active, no overlap.
- 2026-11-28: Re-checked `session leads` before setting `ready-for-review`: `1934178a609d` is `done`, no overlapping active threads.
- 2026-11-28: Round 1 triaged (21 counted findings resolved + 1 rare-path accepted risk). Verified live `agy` 1.5.19 pane behavior with pasted text (`? for shortcuts` hides while text sits in the input box).
- 2026-11-28: Round 2 triaged (11 counted findings resolved). Added `submit_id` idempotency, footer-scoped pane checks, `pendingPastes` ownership guard, serialized `checkReady`, and streaming forward transcript read from `watermark`.
- 2026-11-28: Round 3 clean (0 blocking/major upheld; 3 minor/downgraded resolved, 6 rare-path accepted risks recorded). Drew Spec Mermaid diagram, ran Ready check (`wc.js session list` ok, `codex/preflight.sh` fresh with 120h remaining), set `status: approved`.
- 2026-11-28 — Choice: T1, fixtures: authored concise representative 1.5.19 pane text for `machine/test/fixtures/agy/working.txt` and `pasted-pending.txt` modeled on the described live behavior.
- 2026-11-28 — T1 accepted (band: scout): merged `wc-4d34a3580cd0-w1` (`12233458`); `connectors-contract.test.js` (6/6) and `name-guard.test.js` (2/2) passed.
- 2026-11-28 — Choice: T2, app-hub.test.js: reload the saved thread between failure and retry to verify persistence; capture calls at the hub boundary while forwarding them to the fake machine.
- 2026-11-28 — T2 accepted (band: scout): merged `wc-4d34a3580cd0-w2` (`4a4d2c30`); `app-hub.test.js` (120/120) and `name-guard.test.js` (2/2) passed.
- 2026-11-28 — Dispatched T3 to `wc-4d34a3580cd0-worker-3` (standard / gpt-6.1-terra, branch `wc-4d34a3580cd0-w3`).
- 2026-11-28 — Choice: T3, `machine/service.js`: treat an absent idle timestamp explicitly (`since === undefined`) rather than treating zero as absent.
- 2026-11-28 — T3 accepted (band: self): merged `wc-4d34a3580cd0-w3` (`1519a930`); `connectors-contract.test.js` (6/6), `name-guard.test.js` (2/2), `service.test.js` (132/132), and `agy-submit-recovery.test.js` (11/11) passed.
- 2026-11-28 — Dispatched T4 to `wc-4d34a3580cd0-worker-4` (light / gpt-6-luna, branch `wc-4d34a3580cd0-w4`) to cover remaining Spec §6 edge-case tests.
- 2026-11-28 — T4 accepted (band: scout): merged `wc-4d34a3580cd0-w4` (`86f4dcfe`); `agy-submit-recovery.test.js` (12/12) and `name-guard.test.js` (2/2) passed. Wrote `COMPLETION.md` and set `status: verifying`.
- 2026-11-28 — Verification attempt 1 (`wc-4d34a3580cd0-verifier`, `claude / claude-opus-5-5`) returned `FAIL` on 1 gap (hand-written fixtures + unchanged `fixtures/agy/README.md`).
- 2026-11-28 — R1-1 accepted (band: scout): merged `wc-4d34a3580cd0-w5` (`4b9636ad`); replaced `working.txt` and `pasted-pending.txt` with byte-exact live `agy` 1.5.19 tmux captures and updated `machine/test/fixtures/agy/README.md`; all 4 machine suites passed.
- 2026-11-28 — Verification attempt 2 (`wc-4d34a3580cd0-verifier-2`, `claude / claude-opus-5-5`) returned `PASS` (0 gaps), but `bash test-support/full-run.sh` failed in `machine` on prototype-stub tests and `session.end_reason` error message.
- 2026-11-28 — R2-1 accepted (band: scout): merged `wc-4d34a3580cd0-w7` (`62711b26`); guarded runtime submit maps for prototype-created doubles and preserved `session.end_reason` in `assertLive()`; `bash machine/test/run.sh` (1002/1002) and all targeted suites passed.
- 2026-11-28 — Verification attempt 3 (`wc-4d34a3580cd0-verifier-3`, `claude / claude-opus-5-5`) returned `PASS` (0 gaps, 0 rare paths accepted) on `ae2288f6b3720dabf27d83fe19b868e4e1e036f1`, and `bash test-support/full-run.sh` passed all 8 suites (exit 0).

---
slug: send-now-shortcuts
status: ready-for-review
created: 2026-12-02
---

# Make "Send now" send immediately in Claude, Codex, and Antigravity

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*None.*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is `thorough`. | User chose Thorough on the mode question. | user |
| 2 | Kimi and Pi keep existing paste + `Enter` behavior. | `IDEA.md` scopes new mid-turn shortcuts to Claude, Codex, and `agy`; other connectors fall back cleanly. | defaulted |
| 3 | When a session is already idle by the time a `Send now` submit reaches the machine, send normal `Enter` instead of a mid-turn shortcut. | Prevents an alternate key like `Alt+M` or `Esc` from misfiring on an idle prompt if the turn finished right before delivery. | defaulted |
| 4 | "Send now" steers at the next step rather than interrupting the active tool/step. | User picked "Steer at the next step" on Q1. | user |
| 5 | Mid-turn steer keys: `agy` uses `Alt+M` (`M-m` in tmux) when busy and `queuedMessages` is not `send-immediately` (otherwise `Enter`); `codex` and `claude` use `Enter`. | Confirmed against installed CLIs (`agy` 1.5.22, `codex` 0.172.0, `claude` 2.1.335) and approved by user on Q2. | user |
| 6 | Fix `agy`'s `submitBaseline` and `submitCheck` while busy so pasted text still sitting in the input box returns `pending-enter` instead of falsely returning `accepted`. | Resolves Watch List #1: ensures `M-m` retries if dropped while busy, and avoids double-pasting on retry. | defaulted |
| 7 | Keep `viewer/app/sessions.js:deliver` turn-tracking behavior (`turn_started_at`, `beginTurn`, `thread.sent`, queue retry) unchanged when `midTurn: true`. | Resolves Watch List #2: existing hub and browser tests depend on this lifecycle; only adding `mid_turn: true` to the machine `/submit` request is needed. | defaulted |

## Spec

### Overview

When the user taps **Send now** on a queued message, the hub passes `mid_turn: true` to the machine service's `POST /v1/sessions/:name/submit` route. The machine service asks the session's connector for its submit key sequence via a new optional `submitKeys(session, pane, options)` machine member (defaulting to `['Enter']`), so each CLI receives its real mid-turn steer shortcut without any CLI-name checks outside `connectors/`.

### 1. Connector contract and documentation

- **Files:** `connectors/contract.js`, `connectors/README.md`
- Add `'submitKeys'` to `OPTIONAL.machine` in `connectors/contract.js`.
- In `connectors/contract.js:validate(manifest, half, mod)`, validate that if `half === 'machine'` and `'submitKeys' in mod`, `typeof mod.submitKeys === 'function'`; otherwise throw `fail('submitKeys')`.
- Document `submitKeys` in `connectors/README.md` under **Optional members with no capability flag**:
  - Signature: `submitKeys(session, pane, options)` returns a non-empty array of non-empty tmux key strings (for example `['M-m']` or `['Enter']`).
  - Purpose: Returns the tmux key sequence to submit pasted input when `options.midTurn` is true (default `['Enter']` when absent or when `options.midTurn` is false).
- **Validation:**
  - `node --test machine/test/connectors-contract.test.js`
  - `node --test machine/test/name-guard.test.js`
  - `node connectors/export.js --check`

### 2. Hub mid-turn submit flag

- **Files:** `viewer/app/sessions.js`
- In `deliver(hub, thread, target, options = {})` (`viewer/app/sessions.js`), when `midTurn` (`options.midTurn`) is truthy, include `mid_turn: true` in the `POST /v1/sessions/:name/submit` request body:
  `{ text: submitted, submit_id: next.submit_id, ...(midTurn ? { mid_turn: true } : {}) }`.
- When `midTurn` is falsy (normal turn-end delivery), omit `mid_turn` from the body so normal submissions are unchanged.
- Do not change `sendNow`'s validation, queue ordering, `turn_started_at`, `beginTurn`, `thread.sent`, or retry behavior.
- **Validation:**
  - `node --test viewer/test/app-hub.test.js`

### 3. Machine service `/submit` mid-turn key resolution

- **Files:** `machine/service.js`, `machine/API.md`
- In the HTTP route `POST /v1/sessions/:name/submit` (`machine/service.js`), pass `midTurn: input.mid_turn === true` into `this.submit(name, String(input.text || ''), { submitId: input.submit_id, midTurn: input.mid_turn === true })`.
- Update `MachineService.submit(name, text, { allowStarting = false, submitId = null, midTurn = false } = {})`:
  - Add a helper `resolveSubmitKeys(pane)`:
    - When `midTurn` is true and `typeof adapter?.submitKeys === 'function'`, call `adapter.submitKeys(session, pane, { midTurn: true })`.
    - If the return value is a non-empty array where every element is a non-empty string, use that array; otherwise fall back to `['Enter']`.
    - When `midTurn` is false or `adapter?.submitKeys` is absent, return `['Enter']`.
  - Add a helper `sendKeys(keys)` that sends each key in `keys` sequentially via `this.tmux(['send-keys', '-t', name, key])`, throwing `{ status: 409, message: 'tmux submit failed' }` if any call returns `!ok`.
  - Update `pasteAndEnter` (rename internally or accept `keys`) so it loads the tmux buffer, pastes with `paste-buffer -p -d -b <buffer> -t <name>`, waits `pasteSettleMs`, and calls `sendKeys(keys)`. If `sendKeys(keys)` throws, retain `this.pendingPastes.set(name, text)` as today.
  - **Connectors without `submitBaseline`/`submitCheck`** (Claude, Codex, Kimi, Pi):
    - When `midTurn && typeof adapter?.submitKeys === 'function'`, capture `pane = this.pane(name)` and resolve `keys = resolveSubmitKeys(pane)`.
    - Otherwise use `keys = ['Enter']` (no extra `capture-pane` on normal non-mid-turn submits).
    - Call `pasteAndSend(keys)` and keep existing `retryStartupEnter`, `recordAccepted`, and `turn_active` behavior unchanged.
  - **Connectors with `submitBaseline`/`submitCheck`** (Antigravity):
    - Capture `baselinePane = this.pane(name)` once and pass it to `adapter.submitBaseline(session, baselinePane)`.
    - On attempt 0, compute `keys = resolveSubmitKeys(baselinePane)`. If `baseline.hasPendingText && this.pendingPastes.get(name) === text`, call `sendKeys(keys)` without re-pasting; otherwise call `pasteAndSend(keys)`.
    - On retry attempts (`attempt < submitMaxRetries`):
      - For `verdict === 'pending-enter'`: `assertLive()`, capture a fresh `retryPane = this.pane(name)`, recompute `keys = resolveSubmitKeys(retryPane)`, and call `sendKeys(keys)`. (If the turn finished between attempt 0 and the retry, `resolveSubmitKeys(retryPane)` sees the idle pane and sends `['Enter']` instead of `['M-m']`.)
      - For `verdict === 'dropped'`: `assertLive()`, capture a fresh `retryPane = this.pane(name)`, recompute `keys = resolveSubmitKeys(retryPane)`, and call `pasteAndSend(keys)`.
- Update `machine/API.md`'s row for `POST /v1/sessions/:name/submit` to document optional `submit_id` and `mid_turn` (`boolean`) and explain that when `mid_turn` is true, the connector's mid-turn steer shortcut is used when busy (defaulting to `Enter`).
- **Validation:**
  - `node --test machine/test/service.test.js`
  - `node --test machine/test/agy-submit-recovery.test.js`
  - `node --test machine/test/name-guard.test.js`

### 4. Connector implementations: Antigravity (`agy`), Claude (`claude`), Codex (`codex`)

- **Files:** `connectors/agy/machine.js`, `connectors/claude/machine.js`, `connectors/codex/machine.js`
- **Antigravity (`connectors/agy/machine.js`):**
  - Add a helper `agyQueuedMessagesMode()` that reads JSON from `process.env.WHEELCHAIR_AGY_SETTINGS_PATH || path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json')` (returning `null` on ENOENT, read error, or invalid JSON) and returns `typeof data?.queuedMessages === 'string' ? data.queuedMessages : null`.
  - Add a helper `isBusyWorkingPane(pane, extracted)` that returns `footerText(pane, extracted).includes('esc to cancel') && !module.exports.promptText(pane)` (strictly working, never a permission prompt).
  - Implement `submitKeys(session, pane, options = {})`:
    - If `!options?.midTurn`, return `['Enter']`.
    - Extract `extracted = extractInputBox(pane)`. If `!isBusyWorkingPane(pane, extracted)` (session is already idle, onboarding, or at a permission prompt), return `['Enter']`.
    - If `agyQueuedMessagesMode() === 'send-immediately'`, return `['Enter']` (since `Enter` already steers and `M-m` would queue instead).
    - Otherwise return `['M-m']` (`Alt+M`, Antigravity's "Submit (alternate)" steer shortcut).
  - Fix busy-pane submit verification in `submitBaseline` and `submitCheck`:
    - In `submitBaseline(session, pane)`: set `hasPendingText = extracted !== null && !isEmptyOrPlaceholder(extracted.box)` (remove `!wasBusy &&`) so a failed/unsubmitted mid-turn paste is recognized on retry and not double-pasted.
    - In `submitCheck(session, pane, baseline, text)`: when `baseline.wasBusy` is true, first check `const extracted = extractInputBox(pane)`. If `extracted !== null && !isEmptyOrPlaceholder(extracted.box) && (baseline.hasPendingText || extracted.box !== baseline.inputBox)`, return `'pending-enter'` so the machine retries the submit key (and re-evaluates busy vs idle). Otherwise return `'accepted'` (keeping existing behavior when the input box cleared or the pane is unreadable).
- **Claude (`connectors/claude/machine.js`):**
  - Implement `submitKeys() { return ['Enter']; }` (Claude Code's `Enter` mid-turn queues input for the next tool boundary to steer the running turn without cancelling the active tool).
- **Codex (`connectors/codex/machine.js`):**
  - Implement `submitKeys() { return ['Enter']; }` (Codex CLI's `Enter` mid-turn steers the running turn; `Tab` is the queue shortcut).
- **Kimi and Pi:** Do not add `submitKeys`; they keep the default `['Enter']` fallback.
- **Validation:**
  - `node --test machine/test/agy-submit-recovery.test.js`
  - `node --test machine/test/service.test.js`
  - `node --test machine/test/connectors-contract.test.js`
  - `node --test machine/test/name-guard.test.js`

### 5. Automated tests

- **Files:** `machine/test/agy-submit-recovery.test.js`, `machine/test/service.test.js`, `machine/test/connectors-contract.test.js`, `viewer/test/app-hub.test.js`
- **`machine/test/connectors-contract.test.js`**:
  - Verify `validate` rejects a non-function `submitKeys` on a machine half, and accepts a function `submitKeys`.
- **`machine/test/agy-submit-recovery.test.js`**:
  - Mid-turn submit (`midTurn: true`) on a busy `agy` pane (`working` fixture) with default/missing settings (or `queuedMessages: "queue"`) sends `M-m` instead of `Enter`.
  - Mid-turn submit (`midTurn: true`) on a busy `agy` pane when `WHEELCHAIR_AGY_SETTINGS_PATH` has `{"queuedMessages":"send-immediately"}` sends `Enter` instead of `M-m`.
  - Mid-turn submit (`midTurn: true`) on an idle `agy` pane (`idle` fixture) sends `Enter` instead of `M-m`.
  - Normal submit (`midTurn: false`) on a busy `agy` pane still sends `Enter`.
  - Mid-turn submit on a busy `agy` pane where the pasted text stays stuck in the input box returns `pending-enter` and retries `M-m` without re-pasting; if the pane transitions to idle before the retry, the retry sends `Enter`.
- **`machine/test/service.test.js`**:
  - `POST /v1/sessions/:name/submit` forwards `mid_turn: true` to `submit(..., { midTurn: true })`.
  - Claude and Codex `submitKeys` return `['Enter']` for `midTurn: true` and `midTurn: false`, and `submit(..., { midTurn: true })` succeeds with `Enter`.
- **`viewer/test/app-hub.test.js`**:
  - Verify `sendNow` sends `mid_turn: true` in the `POST /v1/sessions/:name/submit` payload, while normal turn-end `deliver` omits `mid_turn`.
- All temporary files/directories in tests must use `test-support/run-dir.js` (`makeTemp`/`makeTempSync`), never `os.tmpdir()` directly.
- **Validation:**
  - `node --test machine/test/connectors-contract.test.js`
  - `node --test machine/test/agy-submit-recovery.test.js`
  - `node --test machine/test/service.test.js`
  - `node --test viewer/test/app-hub.test.js`
  - `node --test machine/test/name-guard.test.js`

### Non-goals

- No mid-turn shortcuts for Kimi or Pi.
- No hard-interrupt (`Esc` / `Ctrl+C`) mode or new UI button.
- No changes to `docs/guide/` (Send now is not currently documented there, and no guide `Source:` lines are affected).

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

- 2026-12-02: `IDEA.md` confirmed; `PLAN.md` created (`status: planning`); `session leads` checked with no active overlapping threads.
- 2026-12-02: Q1 (steer at next step) and Q2 (per-CLI shortcuts) settled; Watch List emptied; `session leads` rechecked (no overlapping threads); Spec written and `status` set to `ready-for-review`.

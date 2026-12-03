---
slug: send-now-shortcuts
status: done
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
| 6 | Fix `agy`'s `submitBaseline` and `submitCheck` while busy so pasted text still sitting in the input box returns `pending-enter` instead of falsely returning `accepted`. | Resolves Watch List #1: ensures retries happen if `Enter` is dropped while busy, and avoids double-pasting on retry. | defaulted |
| 7 | Keep `viewer/app/sessions.js:deliver` turn-tracking behavior (`turn_started_at`, `beginTurn`, `thread.sent`, queue retry) unchanged when `midTurn: true`. | Resolves Watch List #2: existing hub and browser tests depend on this lifecycle; only adding `mid_turn: true` and stale turn-end filtering is needed. | defaulted |
| 8 | Set `queuedMessages: 'send-immediately'` in wheelchair's per-session `agy` `--settings` file and submit with `Enter`, removing `submitKeys`, home `settings.json` reading, and `WHEELCHAIR_AGY_SETTINGS_PATH`. | Wheelchair already passes `--settings <stateDir>/settings/<name>.json` to every `agy` session. Setting `queuedMessages: 'send-immediately'` there makes `Enter` steer immediately mid-turn and submit normally when idle, without depending on whether `--settings` merges with `~/.gemini/antigravity-cli/settings.json`, without breaking when `prompt.submit_alternate` (`Alt+M`) is remapped in `keybindings.json`, and without a busy-to-idle key mismatch during paste settle. | review-round-1 |
| 9 | Persist a monotonic `turn_end_seq` on each session in `machine/service.js`, return it from `/submit`, ignore `turn_end_seq` changes as acceptance during `midTurn` submit verification, and ignore stale `turn-ended` completions in `viewer/app/sessions.js`. | Prevents a previous turn's `Stop` event from short-circuiting mid-turn submit verification while pasted text is still unsubmitted, and prevents a queued previous-turn `turn-ended` event from prematurely marking the session idle and releasing other queued messages into the new turn. | review-round-1 |
| 10 | In `connectors/agy/machine.js:onTurnEnded`, fall back to checking the first `USER_INPUT` row in `event.agy_transcript` for `[wc:role]` when binding an unbound session on `Stop`. | User chose "Check the transcript's first message" so tapping `Send now` during an Antigravity session's first turn binds cleanly and never leaves the session stuck. | user |

## Spec

### Overview

When the user taps **Send now** on a queued message, the hub passes `mid_turn: true` to the machine service's `POST /v1/sessions/:name/submit` route. Claude (`claude`) and Codex (`codex`) already steer mid-turn on `Enter`; Antigravity (`agy`) is launched with `queuedMessages: 'send-immediately'` in its per-session `--settings` file so `Enter` steers mid-turn and submits normally when idle without relying on `Alt+M` keybindings or home settings. While `mid_turn: true`, the machine service verifies Antigravity's busy composer without letting a previous turn's `Stop` event short-circuit verification, and a persisted per-session `turn_end_seq` prevents a previous turn's `turn-ended` event from releasing other queued messages into the new turn.

```mermaid
flowchart TD
  A["User taps Send now"] --> B["Hub sends mid-turn submit to machine"]
  B --> C["Machine pastes text and presses Enter"]
  C --> D{"Text left the input box?"}
  D -- "Still in input box" --> E["Retry Enter without re-pasting"]
  E --> D
  D -- "Cleared on idle prompt" --> F["Re-paste text and press Enter"]
  F --> D
  D -- "Accepted by CLI" --> G["Machine returns current turn-end sequence"]
  G --> H["Hub records minimum turn-end sequence"]
  H --> I["Later turn-end event arrives at hub"]
  I --> J{"Sequence newer than Send now?"}
  J -- "No (previous turn)" --> K["Record usage or report, keep session busy"]
  J -- "Yes (new turn)" --> L["Mark session idle and deliver next queued message"]
```

### 1. Hub mid-turn submit flag and stale turn-end guard

- **Files:** `viewer/app/sessions.js`
- In `deliver(hub, thread, target, options = {})` (`viewer/app/sessions.js`):
  - When `midTurn` (`options.midTurn`) is truthy, include `mid_turn: true` in the `POST /v1/sessions/:name/submit` request body:
    `{ text: submitted, submit_id: next.submit_id, ...(midTurn ? { mid_turn: true } : {}) }`.
  - When `midTurn` is falsy (normal turn-end delivery), omit `mid_turn` from the body so normal submissions are unchanged.
  - Capture the response `const result = await hub.call(...)`. When `midTurn` is truthy and `Number.isInteger(result?.turn_end_seq)`, record `target.min_turn_end_seq = Math.max(target.min_turn_end_seq || 0, result.turn_end_seq)`.
  - Do not change `sendNow`'s validation, queue ordering, `turn_started_at`, `beginTurn`, `thread.sent`, or retry behavior.
- In `event(hub, payload)` (`viewer/app/sessions.js`):
  - Compute `const turnEnded = ['turn-ended', 'turn_ended', 'turn ended'].includes(type);`.
  - Compute `const staleTurnEnd = ['turn-ended', 'turn_ended', 'turn ended', 'turn-failed', 'limit-hit'].includes(type) && Number.isInteger(payload.turn_end_seq) && Number.isInteger(target.min_turn_end_seq) && payload.turn_end_seq <= target.min_turn_end_seq;`.
  - Keep the existing single event-handling flow intact (do not duplicate the `turn-ended` branch) and gate **only** the idle-making transitions on `!staleTurnEnd`:
    - In the `limit` / `limitEnded` branches (`viewer/app/sessions.js:754-778`): keep recording usage, `limited_until`, and `pendingSwitch`, but only call `endTurn`, set `target.turn_ended = true` / `target.turn_ended_at`, or enqueue `'Continue.'` when `!staleTurnEnd`.
    - In the `turn-failed` branch (`viewer/app/sessions.js:779-789`): keep notifying the starter or adding `"The lead's turn failed"`, but only call `endTurn` and set `target.turn_ended = true` / `target.turn_ended_at` when `!staleTurnEnd`.
    - In the `turn-ended` branch (`viewer/app/sessions.js:807-817`): keep updating `context_tokens`, session IDs, clearing `"The lead's turn failed"`, and calling `deliverReport`, but only call `endTurn`, set `target.turn_ended = true` / `target.turn_ended_at`, and call `quiet.arm(hub, target)` when `!staleTurnEnd`.
    - Gate the `compact` check (`viewer/app/sessions.js:852`) and `deliveryTargets.add(target.name)` (`viewer/app/sessions.js:868`) on `!staleTurnEnd`, so other queued messages stay queued until the new turn completes (any `reportTarget` from `deliverReport` still delivers as usual).
- **Validation:**
  - `node --test viewer/test/app-hub.test.js`

### 2. Machine service `/submit` mid-turn handling and `turn_end_seq` tracking

- **Files:** `machine/service.js`, `machine/API.md`
- Replace the in-memory `this.turnEndSeq` map with a persisted integer `session.turn_end_seq` (default `0`) on each session record:
  - In `hook(...)` (`machine/service.js`), synchronously **before** the first `await` (`beforeTurnEvent`, `copyTranscript`, `onTurnEnded`, `readSteps`), reserve the sequence when `['turn-ended', 'turn-failed', 'limit-hit'].includes(event.type)` (after the `status === 'switching'` and `compacting` early returns):
    `const turnEndSeq = ['turn-ended', 'turn-failed', 'limit-hit'].includes(event.type) ? (current.turn_end_seq = (current.turn_end_seq || 0) + 1) : null;`
    (Reserving before async I/O ensures a previous turn's hook already awaiting transcript or step work gets a sequence `<=` the `attemptEndSeq` returned by a concurrent `Send now` submit. If `onTurnEnded` later returns `{ ignored: true }`, leaving the monotonic counter incremented is harmless.)
  - Persist `current.turn_end_seq` via the existing `await this.persistSessions()` call when finishing `['turn-ended', 'turn-failed', 'limit-hit']`, and include `turn_end_seq: turnEndSeq` on the forwarded event object so the hub receives it on every turn completion.
- In the HTTP route `POST /v1/sessions/:name/submit` (`machine/service.js`), pass `midTurn: input.mid_turn === true` into `this.submit(name, String(input.text || ''), { submitId: input.submit_id, midTurn: input.mid_turn === true })`.
- Update `MachineService.submit(name, text, { allowStarting = false, submitId = null, midTurn = false } = {})` and `runSubmit(name, text, { allowStarting, submitId, midTurn = false })`:
  - Change `this.acceptedSubmits` from `Map<name, Set<submitId>>` to `Map<name, Map<submitId, { turnEndSeq }>>` (still capped at 20 entries per session).
    - When `submitId` is already recorded, return `{ ok: true, duplicate: true, ...(midTurn && Number.isInteger(saved.turnEndSeq) ? { turn_end_seq: saved.turnEndSeq } : {}) }` so a retried `Send now` after a lost response still receives the original `turn_end_seq` floor, while normal (`!midTurn`) duplicate responses stay `{ ok: true, duplicate: true }`.
    - Have `recordAccepted(turnEndSeq)` store `{ turnEndSeq: midTurn ? turnEndSeq : null }`.
  - Track `let attemptEndSeq = session.turn_end_seq || 0;` and refresh `attemptEndSeq = session.turn_end_seq || 0;` immediately before each `enter()` call (including after `pasteSettleMs` inside `pasteAndEnter` and before any retry `enter()`).
  - Wrap every `enter()` call (attempt-0 pending-paste `enter()`, `pasteAndEnter`'s `enter()`, and retry `pending-enter` `enter()`) with `try { enter(); } catch (error) { this.pendingPastes.set(name, text); throw error; }` so a tmux send failure on retry preserves paste ownership and prevents double-pasting on the next hub retry.
  - **Connectors without `submitBaseline`/`submitCheck`** (Claude, Codex, Kimi, Pi):
    - Keep `pasteAndEnter()`, `retryStartupEnter`, `recordAccepted(attemptEndSeq)`, and `turn_active` behavior (comparing `(session.turn_end_seq || 0) === attemptEndSeq`), and return `midTurn ? { ok: true, turn_end_seq: attemptEndSeq } : { ok: true }`.
  - **Connectors with `submitBaseline`/`submitCheck`** (Antigravity):
    - Call `const baseline = adapter.submitBaseline(session, this.pane(name), { midTurn });`.
    - In the verification poll loop:
      - Only short-circuit with `verdict = 'accepted'` on `(session.turn_end_seq || 0) !== attemptEndSeq` when `!midTurn`. When `midTurn` is true, do **not** treat a `turn_end_seq` increment as acceptance (a `Stop` event from the previous turn must not hide pasted text still sitting in the composer).
      - Call `verdict = adapter.submitCheck(session, this.pane(name), baseline, text, { midTurn });`.
    - When `verdict === 'accepted' || verdict === 'inconclusive'`:
      - Clear `pendingPastes`, call `recordAccepted(attemptEndSeq)`, set `session.turn_active = true` and `session.turn_transcript_offset = baseline.transcriptSize ?? 0` if `(session.turn_end_seq || 0) === attemptEndSeq`, and return `midTurn ? { ok: true, turn_end_seq: attemptEndSeq } : { ok: true }`.
    - On retries (`attempt < submitMaxRetries`), keep `pending-enter` (re-send `Enter` without re-pasting, preserving `pendingPastes` on throw) and `dropped` (`pasteAndEnter()`).
- Update `machine/API.md`:
  - Document optional `submit_id` and `mid_turn` (`boolean`) and response `turn_end_seq` (included when `mid_turn` is true) on `POST /v1/sessions/:name/submit`.
  - Update the Antigravity connector note (`machine/API.md:107`) to note that per-session `--settings` sets `trustedWorkspaces` and `queuedMessages: "send-immediately"` (new sessions started after the update get this setting; already-running Antigravity sessions need a restart).
- **Validation:**
  - `node --test machine/test/service.test.js`
  - `node --test machine/test/agy-submit-recovery.test.js`
  - `node --test machine/test/name-guard.test.js`

### 3. Antigravity connector mid-turn configuration and verification

- **Files:** `connectors/agy/machine.js`, `connectors/README.md`
- **Antigravity (`connectors/agy/machine.js`):**
  - In `command(input, session, worktree, context)`, set `settings: { trustedWorkspaces: [worktree], queuedMessages: 'send-immediately' }` so every wheelchair-managed `agy` session steers immediately on `Enter` while busy and submits normally on `Enter` when idle, without modifying `~/.gemini/antigravity-cli/settings.json` or depending on `Alt+M` keybindings.
  - In `submitBaseline(session, pane, options = {})`:
    - Set `hasPendingText = (!wasBusy || options?.midTurn === true) && extracted !== null && !isEmptyOrPlaceholder(extracted.box);`.
    - Normal submits (`midTurn` falsy) and `raw()` (which passes no `options`) keep the exact existing `!wasBusy` behavior and never reset `turn_transcript_offset` while busy.
  - In `submitCheck(session, pane, baseline, text, options = {})`:
    - Keep the transcript `USER_INPUT` check first.
    - Guard the `!baseline.bound && session.source_transcript` shortcut so it runs only when `!options?.midTurn` (or `!baseline.wasBusy`): during Antigravity's first turn (when `source_transcript` starts unbound), a `Stop` hook binding `source_transcript` while a mid-turn paste is still sitting in the composer must **not** short-circuit to `'accepted'`.
    - When `baseline.wasBusy` is true:
      - If `!options?.midTurn`, keep existing `return 'accepted';` unchanged.
      - If `options?.midTurn` is true: extract `const extracted = extractInputBox(pane)`.
        - If `extracted !== null && !isEmptyOrPlaceholder(extracted.box) && (baseline.hasPendingText || extracted.box !== baseline.inputBox)`, return `'pending-enter'` so the machine retries `Enter` without re-pasting.
        - If `extracted !== null && isIdleFooter(pane, extracted) && isEmptyOrPlaceholder(extracted.box) && (!baseline.bound || transcriptReadable)`, return `'dropped'` so the machine re-pastes and presses `Enter` on the now-idle pane.
        - Otherwise return `'accepted'` (e.g., composer cleared while busy or pane unreadable).
  - In `onTurnEnded(session, event)`:
    - When `!session.agy_conversation_id`, keep the fast check `event.last_user_input?.startsWith('[wc:role]')`; if that is false and `event.conversation_id && event.agy_transcript` are present, fall back to reading the first `USER_INPUT` row from `event.agy_transcript` and binding `session.agy_conversation_id` and `session.source_transcript` if its `content` starts with `'[wc:role]'` or `'<USER_REQUEST>\n[wc:role]'`. (When a user taps **Send now** during Antigravity's very first turn and the turn consumes the steering message, the first `Stop` hook reports the steering text as `lastUserInput` rather than `[wc:role]`; without this fallback, `onTurnEnded` would ignore the `Stop` permanently and leave the session unbound.)
- **Claude (`connectors/claude/machine.js`) and Codex (`connectors/codex/machine.js`):**
  - No code changes required (`Enter` already steers mid-turn in both CLIs; add no unnecessary `submitKeys` hook or extra `capture-pane`).
- **Kimi and Pi:** No changes; keep existing paste + `Enter` behavior.
- **Documentation (`connectors/README.md`):**
  - Update the `submitBaseline` and `submitCheck` rows in the optional-members table to show the optional `options` argument (`{ midTurn }`).
- **Validation:**
  - `node --test machine/test/agy-submit-recovery.test.js`
  - `node --test machine/test/accounts.test.js`
  - `node --test machine/test/service.test.js`
  - `node --test machine/test/connectors-contract.test.js`
  - `node --test machine/test/name-guard.test.js`

### 4. User guide update

- **Files:** `docs/guide/threads.md`, `docs/guide/README.md`, and any `docs/guide/*.md` files whose `Source:` line numbers shift (`docs/guide/handoffs.md`, `docs/guide/agents-and-models.md`, `docs/guide/projects-and-tools.md`)
- Add a concise question and answer in `docs/guide/threads.md` explaining **Send now**:
  - While a Claude, Codex, or Antigravity lead is busy on a turn, tapping **Send now** on a queued message sends it into the running turn at the next step rather than waiting for the turn to end; other queued messages stay queued until the turn finishes.
  - Note that wheelchair starts Antigravity sessions with `queuedMessages: 'send-immediately'`, so pressing Enter directly in an Antigravity session's browser terminal while busy also joins the running turn (matching Claude and Codex), and Antigravity sessions started before this update need a restart to pick up the setting.
  - Include accurate `Source:` references.
- Add the matching link under **Threads** in `docs/guide/README.md`.
- Update any existing `Source:` line numbers in `docs/guide/*.md` that shifted due to edits in `machine/service.js`, `viewer/app/sessions.js`, or `connectors/agy/machine.js`.
- **Validation:**
  - Verify every `Source:` `file:line` added or updated in `docs/guide/` points to the exact line in the worktree.

### 5. Automated tests

- **Files:** `machine/test/agy-submit-recovery.test.js`, `machine/test/service.test.js`, `machine/test/accounts.test.js`, `viewer/test/app-hub.test.js`
- **`machine/test/accounts.test.js` and `machine/test/service.test.js`**:
  - Update existing `agy` settings assertions to expect `{ trustedWorkspaces: [...], queuedMessages: 'send-immediately' }`.
  - In `machine/test/accounts.test.js:122-123`, remove host-path dependence on both unbound-session tests:
    - Update the `stop-tools.json` rejection test so its `transcriptPath` points to the checked-in non-role fixture `machine/test/fixtures/agy/transcript.jsonl` (avoiding dependence on the host path in `stop-tools.json`, which may exist on the host and start with `[wc:role]`), and add a positive fallback assertion (on a fresh `session`) pointing `transcriptPath` at `machine/test/fixtures/agy/transcript-tools.jsonl` (whose first `USER_INPUT` starts with `<USER_REQUEST>\n[wc:role]`) verifying `onTurnEnded` binds `agy_conversation_id` and `source_transcript`.
    - Update the adjacent `stop-role.json` fast-path test (`accounts.test.js:123`) so its `transcriptPath` points to the checked-in non-role fixture `machine/test/fixtures/agy/transcript.jsonl` and expects `{ context_tokens: 9470 }`, removing its host-path dependency and proving that `lastUserInput` starting with `[wc:role]` alone authorizes binding.
  - Verify `POST /v1/sessions/:name/submit` forwards `mid_turn: true`, returns `turn_end_seq` only when `mid_turn` is true (normal submits keep exact `{ ok: true }` / `{ ok: true, duplicate: true }`), and replays the original `turn_end_seq` on a duplicate `mid_turn: true` `submit_id` retry (simulating a lost submit response).
  - Verify `hook` reserves and increments `session.turn_end_seq` before async I/O (including when a previous turn's hook is still awaiting transcript/step preparation when a `midTurn` submit presses `Enter`), persists `turn_end_seq`, and includes `turn_end_seq` in emitted `turn-ended` / `turn-failed` / `limit-hit` events.
- **`machine/test/agy-submit-recovery.test.js`**:
  - Mid-turn submit (`midTurn: true`) on a busy `agy` pane where pasted text stays stuck in the input box returns `pending-enter` and retries `Enter` without re-pasting.
  - Mid-turn submit (`midTurn: true`) when a previous-turn `Stop` event arrives while pasted text is still in the composer does **not** short-circuit to `accepted` (both with a bound transcript and with an initially unbound transcript that `Stop` binds); it retries `Enter` on the now-idle pane, sets `turn_active = true`, and returns the updated `turn_end_seq`.
  - Mid-turn submit (`midTurn: true`) when a previous-turn `Stop` event arrives and the pasted text was dropped from the now-idle composer returns `dropped` and re-pastes + presses `Enter`.
  - Retry `pending-enter` `Enter` failure at tmux preserves `pendingPastes` so the next retry does not double-paste.
  - First-turn `Send now` steering on Antigravity where the steering message is consumed before the first `Stop` hook arrives (so `lastUserInput` is the steering text instead of `[wc:role]`, while the transcript's first `USER_INPUT` row starts with `[wc:role]`): `onTurnEnded` still binds `agy_conversation_id` and `source_transcript` and does not ignore the completion.
  - Normal submit (`midTurn: false`) and `raw(name, 'Enter')` while `agy` is busy with text in the composer keep existing behavior (`raw` does not reset `turn_transcript_offset`, and normal submits keep exact `{ ok: true }` responses).
- **`viewer/test/app-hub.test.js`**:
  - Verify `sendNow` sends `mid_turn: true` in `POST /v1/sessions/:name/submit`, while normal turn-end `deliver` omits `mid_turn`.
  - Verify that when a previous turn's `turn-ended`, `turn-failed`, `limit-hit`, or limit-carrying `turn-ended` event (`turn_end_seq <= min_turn_end_seq`) arrives after `sendNow` succeeds (including via a duplicate `submit_id` retry after a lost response), the hub preserves usage/error/report updates without marking the lead idle or delivering a second queued message into the new turn; once a newer `turn-ended` (`turn_end_seq > min_turn_end_seq`) arrives, the second queued message is delivered normally.
- All temporary files/directories in tests must use `test-support/run-dir.js` (`makeTemp`/`makeTempSync`), never `os.tmpdir()` directly.
- **Validation:**
  - `node --test machine/test/agy-submit-recovery.test.js`
  - `node --test machine/test/accounts.test.js`
  - `node --test machine/test/service.test.js`
  - `node --test viewer/test/app-hub.test.js`
  - `node --test machine/test/connectors-contract.test.js`
  - `node --test machine/test/name-guard.test.js`

### Non-goals

- No mid-turn shortcuts for Kimi or Pi.
- No hard-interrupt (`Esc` / `Ctrl+C`) mode or new UI button.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Busy-to-idle transition during `pasteSettleMs` before attempt 0 sends its key | Rare path (requires sub-second race inside 50ms settle window), and eliminated by setting `queuedMessages: 'send-immediately'` on `agy` so `Enter` works in both busy and idle states. | 1 |
| Concurrent `persistSessions()` renames finishing out of order followed immediately by a machine restart reusing a filtered `turn_end_seq` | Rare path per `realism.md`: requires two concurrent `persistSessions()` atomic renames to complete in reverse order AND a machine service restart before the next save. | 2 |
| Ignored late duplicate `Stop` after a synthetic idle turn-end bumping `turn_end_seq` during a normal submit's ~1s verification window | Rare path per `realism.md`: requires a synthetic idle turn-end, a delayed duplicate real `Stop`, and a normal submit inside the same ~1s window. | 3 |
| Stale `limit-hit` arriving mid-`Send now` triggering a live account switch | Rare path per `realism.md`: requires a rate-limit event inside the sub-second window of a `Send now` click with a backup account available (and the rate-limited account would fail anyway). | 3 |
| Lost `/submit` HTTP response followed by turn completion before retry causing a duplicate-`submit_id` retry via normal `deliver` to mark the session busy | Rare path per `realism.md` and pre-existing duplicate-submit behavior in `viewer/app/sessions.js:628-655` (not introduced by `Send now`). | 3 |
| First-turn `Send now` consumed AND first turn finishing with `Stop` binding `source_transcript` inside the ~1s submit verification window while `baseline.bound` was false | Rare path per `realism.md`: requires first-turn mid-turn steering to be consumed and the entire first turn to finish inside the submit verification poll window. | 4 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Verify on Linux and macOS that Claude, Codex, and Antigravity (`agy` with `--settings` `queuedMessages: 'send-immediately'`) each take up a mid-turn `Send now` message at the next step of a running turn, including an Antigravity turn that finishes during delivery. | 1 |

## Review Rounds

### Round 1

Lanes: claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes

| # | Severity | Lens | Summary | Verdict | Evidence / Action |
|---|---|---|---|---|---|
| 1 | major | intent | Reading `~/.gemini/antigravity-cli/settings.json` conflicts with `agy --settings <stateDir>/settings/<name>.json` if `--settings` replaces rather than merges; write `queuedMessages` into the generated settings file instead. | upheld | Confirmed in `connectors/agy/machine.js:130,169` and `agy --help`. Fixed by writing `queuedMessages: 'send-immediately'` into per-session `--settings`, removing `submitKeys`, `agyQueuedMessagesMode()`, and `WHEELCHAIR_AGY_SETTINGS_PATH` (Decision #8). |
| 2 | minor | intent | Busy-pane `submitBaseline`/`submitCheck` change affected normal submits and `raw()` (`turn_transcript_offset` reset while busy). | upheld | Confirmed in `machine/service.js:1695-1708` and `connectors/agy/machine.js:186,210`. Fixed by gating busy-pane `hasPendingText` and `pending-enter`/`dropped` checks on `options?.midTurn === true`. |
| 3 | minor | intent | Claude and Codex `submitKeys() { return ['Enter']; }` were no-ops that added an extra `capture-pane`. | upheld | Fixed alongside #1 by removing `submitKeys` entirely. |
| 4 | blocking | mechanics | Previous-turn Antigravity `Stop` event incremented `turnEndSeq` and short-circuited `runSubmit` verification to `accepted` while pasted text was still in the composer. | upheld | Confirmed in `machine/service.js:1674,2082`. Fixed by skipping the `turn_end_seq` short-circuit when `midTurn` is true and updating `attemptEndSeq` before each attempt's key send (Decision #9). |
| 5 | major | mechanics | Previous-turn `turn-ended` event queued behind `withThread(id)` ran after `sendNow`, marking the session idle and releasing other queued messages into the new turn. | upheld | Confirmed in `viewer/app/hub.js:223-226` and `viewer/app/sessions.js:653-655,807-810,868-869`. Fixed by persisting `session.turn_end_seq`, returning it from `/submit`, and ignoring stale `turn-ended` idle transitions/deliveries in `sessions.event` (Decision #9). |
| 6 | major | mechanics | Antigravity's `Alt+M` (`prompt.submit_alternate`) can be remapped or disabled in `keybindings.json`. | upheld | Confirmed `prompt.submit_alternate` is rebindable in `agy`. Fixed alongside #1 by setting `queuedMessages: 'send-immediately'` in per-session `--settings` so `Enter` steers without `Alt+M`. |
| 7 | minor | mechanics | Rare path: Antigravity becomes idle during `pasteSettleMs` after attempt 0 selects `M-m`. | accepted-risk | Rare path per `realism.md`, and eliminated by #1 (`Enter` works in both busy and idle states). Recorded in Accepted Risks. |
| 8 | minor | mechanics | Retry `pending-enter` `sendKeys` failure could exit without preserving `pendingPastes`, allowing double-paste on next hub retry. | upheld | Confirmed in `machine/service.js:1687`. Fixed by wrapping retry `enter()` in `try/catch` that preserves `pendingPastes.set(name, text)`. |
| 9 | minor | mechanics | Unconditional `hasPendingText` affected `raw()` Enter/Ctrl+M while `agy` is busy. | upheld | Duplicate of #2's `raw()` point; fixed together with #2. |
| 10 | minor | mechanics | Excluding `docs/guide/` conflicted with `CONTRIBUTING.md:43` and left shifted `Source:` lines un-updated. | upheld | Confirmed in `CONTRIBUTING.md:43` and `docs/guide/threads.md:79`. Added Spec §4 for `docs/guide/threads.md`, `docs/guide/README.md`, and shifted `Source:` references. |
| 11 | minor | mechanics | Check once built: verify on Linux and macOS that each CLI takes up a mid-turn message, including an `agy` turn finishing during delivery. | check-once-built | Recorded in `## Check Once Built`. |

### Round 2

Lanes: claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes

| # | Severity | Lens | Summary | Verdict | Evidence / Action |
|---|---|---|---|---|---|
| 1 | minor | intent | `queuedMessages: 'send-immediately'` also affects `Enter` typed directly in an `agy` browser terminal (`raw()`); document in `docs/guide/threads.md`. | upheld | Added to Spec §4 (`docs/guide/threads.md` Send now entry). |
| 2 | minor | intent | Spec §1's separate "still do / skip" lists invite duplicating the `turn-ended` branch instead of gating only idle-making effects on `!staleTurnEnd`. | upheld | Simplified Spec §1 to keep the single existing event flow and gate only idle-making transitions on `!staleTurnEnd`. |
| 3 | minor | intent | Rare path: stale filter covered only `turn-ended`, not `turn-failed` or `limit-hit`. | upheld | Fixed alongside #5 by including `turn-failed` and `limit-hit` in `staleTurnEnd`. |
| 4 | major | mechanics | `hook()` awaited transcript/step I/O before incrementing `turn_end_seq`, so an in-flight previous-turn hook could get a sequence above `attemptEndSeq`. | upheld | Confirmed in `machine/service.js:2062-2084`. Fixed in Spec §2 by reserving `current.turn_end_seq` synchronously at the start of `hook()` before the first `await`. |
| 5 | major | mechanics | Stale-event guard left idle transitions active on `turn-failed`, `limit-hit`, and limit-carrying `turn-ended` events. | upheld | Confirmed in `viewer/app/sessions.js:752-789,868-869`. Fixed in Spec §1 by extending `staleTurnEnd` to all three turn-ending event types and gating idle transitions across `limit`/`limitEnded`, `turn-failed`, `turn-ended`, `compact`, and `deliveryTargets`. |
| 6 | major | mechanics | Unbound first-turn `agy` `Stop` binding `source_transcript` hit the `!baseline.bound && session.source_transcript` shortcut before the busy-pane pending-text check. | upheld | Confirmed in `connectors/agy/machine.js:209`. Fixed in Spec §3 by gating that shortcut on `!options?.midTurn` (or `!baseline.wasBusy`) and adding an unbound-transcript test case in Spec §5. |
| 7 | major | mechanics | Duplicate `submit_id` retry after a lost submit response omitted `turn_end_seq`, bypassing `min_turn_end_seq` on retry. | upheld | Confirmed in `machine/service.js:1632-1637`. Fixed in Spec §2 by storing `{ turnEndSeq }` per `submitId` in `acceptedSubmits` and replaying `turn_end_seq` on `midTurn` duplicate acknowledgements. |
| 8 | major | mechanics | Existing `agy` leads started before upgrade keep old launch settings until restarted. | downgraded | Downgraded to `minor`: launch-time settings always apply to newly started sessions (`CONTRIBUTING.md:69`), and no work is lost. Documented the restart requirement explicitly in Spec §2 (`machine/API.md`) and Spec §4 (`docs/guide/threads.md`). |
| 9 | major | mechanics | Rare path: concurrent `persistSessions()` renames finishing out of order followed by a restart could reuse a filtered `turn_end_seq`. | accepted-risk | Rare path per `realism.md` (requires concurrent out-of-order renames plus an immediate restart). Recorded in Accepted Risks. |
| 10 | minor | mechanics | Adding `turn_end_seq` to normal (`!midTurn`) submit responses broke exact `{ ok: true }` assertions in `machine/test/agy-submit-recovery.test.js:114,122,139`. | upheld | Confirmed in `machine/test/agy-submit-recovery.test.js:114,122,139,142`. Fixed in Spec §2 by including `turn_end_seq` only on `midTurn: true` responses. |

### Round 3

Lanes: claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes

| # | Severity | Lens | Summary | Verdict | Evidence / Action |
|---|---|---|---|---|---|
| 1 | minor | intent | Rare path: reserving `turn_end_seq` before `onTurnEnded` can bump the counter on an ignored late duplicate `Stop` during a normal submit's ~1s check. | accepted-risk | Rare path per `realism.md` (requires synthetic idle turn-end + delayed duplicate real `Stop` inside a normal submit's ~1s check). Recorded in Accepted Risks. |
| 2 | major | mechanics | Stale limit event can still schedule a live account switch after `Send now` starts fresh work. | accepted-risk | Rare path per `realism.md` (sub-second race between `limit-hit` and `Send now`, and the account is already rate-limited). Recorded in Accepted Risks. |
| 3 | major | mechanics | Lost `/submit` response followed by turn completion before retry can cause normal `deliver` retry's duplicate ack to mark the lead busy again. | accepted-risk | Rare path per `realism.md` and pre-existing lost-response duplicate-ack behavior in `viewer/app/sessions.js:628-655`. Recorded in Accepted Risks. |
| 4 | major | mechanics | First-turn Antigravity `Send now` consumed before the first `Stop` sets `lastUserInput` to the steering text, causing `onTurnEnded` (`!last_user_input.startsWith('[wc:role]')`) to ignore `Stop` permanently and leave the session unbound. | upheld | Confirmed in `connectors/agy/machine.js:289-293` and `machine/test/fixtures/agy/transcript-tools.jsonl:1`. Fixed in Spec §3 (`onTurnEnded` falls back to checking the first `USER_INPUT` row in `event.agy_transcript` for `[wc:role]`) and added a test case in Spec §5. |

### Round 4

Lanes: claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes

| # | Severity | Lens | Summary | Verdict | Evidence / Action |
|---|---|---|---|---|---|
| 1 | blocking | mechanics | `machine/test/accounts.test.js:122` asserts `onTurnEnded(session, hookEvent(raw('stop-tools.json')))` returns `{ ignored: true }`, but `stop-tools.json:13` references a host transcript path that exists on this host and starts with `[wc:role]`, so the Round 4 fallback would bind it and fail `accounts.test.js`. | upheld | Confirmed in `machine/test/accounts.test.js:122` and `machine/test/fixtures/agy/stop-tools.json:13`. Fixed in Spec §5 by pointing the rejection test's `transcriptPath` at the checked-in non-role fixture `machine/test/fixtures/agy/transcript.jsonl` and adding a positive case pointing at `machine/test/fixtures/agy/transcript-tools.jsonl`. |
| 2 | minor | mechanics | Rare path: if first-turn `Send now` is consumed and the first `Stop` binds `source_transcript` inside the submit verification window, `baseline.bound` stays false so the empty idle composer classifies as `dropped`. | accepted-risk | Rare path per `realism.md` (requires first-turn steer consumption + full turn completion inside the ~1s verification window). Recorded in Accepted Risks. |

### Round 5

Lanes: claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes

| # | Severity | Lens | Summary | Verdict | Evidence / Action |
|---|---|---|---|---|---|
| 1 | blocking | mechanics | `machine/test/accounts.test.js:123` still reads `stop-role.json`'s host path and expects `{ context_tokens: 9430 }`, which returns `{}` on a clean checkout where that host path does not exist. | upheld | Confirmed in `machine/test/accounts.test.js:123`, `machine/test/fixtures/agy/stop-role.json:13`, and `machine/test/fixtures/agy/transcript.jsonl:2` (`input_tokens: 9470`). Fixed in Spec §5 by pointing the `stop-role.json` test's `transcriptPath` at `machine/test/fixtures/agy/transcript.jsonl` and expecting `{ context_tokens: 9470 }`. |

### Round 6

Lanes: claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes

No findings (both lanes clean).

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Hub mid-turn submit flag, `min_turn_end_seq`, stale turn-end guard, and hub tests (Spec §1, §5) | `viewer/app/sessions.js`, `viewer/test/app-hub.test.js` | standard / gpt-6.1-terra | `wc-29ee2a993e74-worker` | `node --test viewer/test/app-hub.test.js`, `node --test machine/test/name-guard.test.js` | done |
| T2 | Machine `/submit` `mid_turn`, persisted `turn_end_seq`, `agy` mid-turn config & verification, and machine tests (Spec §2, §3, §5) | `machine/service.js`, `machine/API.md`, `connectors/agy/machine.js`, `connectors/README.md`, `machine/test/service.test.js`, `machine/test/accounts.test.js`, `machine/test/agy-submit-recovery.test.js` | standard / gpt-6.1-terra | `wc-29ee2a993e74-worker-2` | `node --test machine/test/agy-submit-recovery.test.js`, `node --test machine/test/accounts.test.js`, `node --test machine/test/service.test.js`, `node --test machine/test/connectors-contract.test.js`, `node --test machine/test/name-guard.test.js` | done |
| T3 | User guide Send now entry and script-driven `Source:` line remap (Spec §4) | `docs/guide/` | standard / gpt-6.1-terra | `wc-29ee2a993e74-worker-3` | Verify every added/updated `Source:` `file:line` in `docs/guide/` | done |

## Log

- 2026-12-02: `IDEA.md` confirmed; `PLAN.md` created (`status: planning`); `session leads` checked with no active overlapping threads.
- 2026-12-02: Q1 (steer at next step) and Q2 (per-CLI shortcuts) settled; Watch List emptied; `session leads` rechecked (no overlapping threads); Spec written and `status` set to `ready-for-review`.
- 2026-12-02: Round 1 triaged (9 upheld, 1 rare-path accepted-risk, 1 check-once-built); Spec updated for Round 2 (Decisions #8 and #9).
- 2026-12-02: Round 2 triaged (8 upheld, 1 downgraded to minor and fixed, 1 rare-path accepted-risk); Spec updated for Round 3.
- 2026-12-02: Round 3 triaged (1 upheld major fixed, 3 rare-path accepted-risk); 3-round review budget reached, posting `needs` card for user decision.
- 2026-12-02: User confirmed transcript fallback for Antigravity turn-1 binding (Decision #10); review budget reset, starting Round 4.
- 2026-12-02: Round 4 triaged (1 upheld blocking fixed in Spec §5 `accounts.test.js`, 1 rare-path accepted-risk); starting Round 5.
- 2026-12-02: Round 5 triaged (1 upheld blocking fixed in Spec §5 `accounts.test.js:123`); starting Round 6.
- 2026-12-02: Round 6 clean (both lanes); added Spec Mermaid diagram, ran Ready check (hub/machine reachable, Codex preflight fresh, Claude/Codex/Antigravity CLIs present), and set `status: approved`.
- 2026-12-02 — Choice: T1, `viewer/test/app-hub.test.js`: used a controlled hub machine-call response (`midTurnFixture`) to simulate a lost response and duplicate acknowledgement.
- 2026-12-02 — T1 accepted (band: scout): merged `wc-29ee2a993e74-w1` (`fb3e0adb2`); hub mid-turn submit flag, `min_turn_end_seq`, stale turn-end guards, and 5 hub tests verified.
- 2026-12-02 — T2 accepted (band: scout): merged `wc-29ee2a993e74-w2` (`e494e5771`); machine `/submit` `mid_turn`, persisted `turn_end_seq`, `agy` `queuedMessages: 'send-immediately'` and mid-turn verification/binding, API/connector docs, and all 5 machine test suites verified.
- 2026-12-02 — Choice: T3, `docs/guide/threads.md`: placed the Send now question immediately after the introduction to threads for discoverability.
- 2026-12-02 — T3 accepted (band: scout): merged `wc-29ee2a993e74-w3` (`ca6f2a2db`); Send now user guide entry added and shifted `Source:` lines remapped via difflib from merge-base `36d36010fa707ba6c8a6d412af6474cf1663c595`.
- 2026-12-02 — Build verified and full run passed (sub-lead result at `d27bbd13c8d11b202144498be8b376e845fa2ac3`); set `status: done`.

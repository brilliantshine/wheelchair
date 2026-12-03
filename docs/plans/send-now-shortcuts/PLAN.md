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
| 6 | Fix `agy`'s `submitBaseline` and `submitCheck` while busy so pasted text still sitting in the input box returns `pending-enter` instead of falsely returning `accepted`. | Resolves Watch List #1: ensures retries happen if `Enter` is dropped while busy, and avoids double-pasting on retry. | defaulted |
| 7 | Keep `viewer/app/sessions.js:deliver` turn-tracking behavior (`turn_started_at`, `beginTurn`, `thread.sent`, queue retry) unchanged when `midTurn: true`. | Resolves Watch List #2: existing hub and browser tests depend on this lifecycle; only adding `mid_turn: true` and stale turn-end filtering is needed. | defaulted |
| 8 | Set `queuedMessages: 'send-immediately'` in wheelchair's per-session `agy` `--settings` file and submit with `Enter`, removing `submitKeys`, home `settings.json` reading, and `WHEELCHAIR_AGY_SETTINGS_PATH`. | Wheelchair already passes `--settings <stateDir>/settings/<name>.json` to every `agy` session. Setting `queuedMessages: 'send-immediately'` there makes `Enter` steer immediately mid-turn and submit normally when idle, without depending on whether `--settings` merges with `~/.gemini/antigravity-cli/settings.json`, without breaking when `prompt.submit_alternate` (`Alt+M`) is remapped in `keybindings.json`, and without a busy-to-idle key mismatch during paste settle. | review-round-1 |
| 9 | Persist a monotonic `turn_end_seq` on each session in `machine/service.js`, return it from `/submit`, ignore `turn_end_seq` changes as acceptance during `midTurn` submit verification, and ignore stale `turn-ended` completions in `viewer/app/sessions.js`. | Prevents a previous turn's `Stop` event from short-circuiting mid-turn submit verification while pasted text is still unsubmitted, and prevents a queued previous-turn `turn-ended` event from prematurely marking the session idle and releasing other queued messages into the new turn. | review-round-1 |

## Spec

### Overview

When the user taps **Send now** on a queued message, the hub passes `mid_turn: true` to the machine service's `POST /v1/sessions/:name/submit` route. Claude (`claude`) and Codex (`codex`) already steer mid-turn on `Enter`; Antigravity (`agy`) is launched with `queuedMessages: 'send-immediately'` in its per-session `--settings` file so `Enter` steers mid-turn and submits normally when idle without relying on `Alt+M` keybindings or home settings. While `mid_turn: true`, the machine service verifies Antigravity's busy composer without letting a previous turn's `Stop` event short-circuit verification, and a persisted per-session `turn_end_seq` prevents a previous turn's `turn-ended` event from releasing other queued messages into the new turn.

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
  - Compute `const staleTurnEnd = turnEnded && Number.isInteger(payload.turn_end_seq) && Number.isInteger(target.min_turn_end_seq) && payload.turn_end_seq <= target.min_turn_end_seq;`.
  - When `staleTurnEnd` is true (the `turn-ended` event belongs to a turn that finished before or during the `Send now` submit):
    - Still update `target.context_tokens`, session IDs (`cli_session_id`, `codex_thread_id`, `agy_conversation_id`), clear any open `"The lead's turn failed"` needs card, deliver any report via `deliverReport` (adding `reportTarget.name` to `deliveryTargets` if present), clear `permission_open`/`needs_open` if open, record `delivery_id`, and save the thread.
    - Do **not** call `endTurn(target, ...)`, do **not** set `target.turn_ended = true` or `target.turn_ended_at`, do **not** call `quiet.arm(hub, target)`, do **not** trigger `compact`, and do **not** add `target.name` to `deliveryTargets` (so other queued messages stay queued until the new turn completes).
  - When `staleTurnEnd` is false, keep all existing `turn-ended` behavior unchanged.
- **Validation:**
  - `node --test viewer/test/app-hub.test.js`

### 2. Machine service `/submit` mid-turn handling and `turn_end_seq` tracking

- **Files:** `machine/service.js`, `machine/API.md`
- Replace the in-memory `this.turnEndSeq` map with a persisted integer `session.turn_end_seq` (default `0`) on each session record:
  - In `hook(...)` (`machine/service.js`), when `['turn-ended', 'turn-failed', 'limit-hit'].includes(event.type)`:
    - Increment `current.turn_end_seq = (current.turn_end_seq || 0) + 1;` (persisted by the existing `await this.persistSessions()` call on that line).
    - Include `turn_end_seq: current.turn_end_seq` on the forwarded event object so the hub receives it on every turn completion.
- In the HTTP route `POST /v1/sessions/:name/submit` (`machine/service.js`), pass `midTurn: input.mid_turn === true` into `this.submit(name, String(input.text || ''), { submitId: input.submit_id, midTurn: input.mid_turn === true })`.
- Update `MachineService.submit(name, text, { allowStarting = false, submitId = null, midTurn = false } = {})` and `runSubmit(name, text, { allowStarting, submitId, midTurn = false })`:
  - Track `let attemptEndSeq = session.turn_end_seq || 0;` and refresh `attemptEndSeq = session.turn_end_seq || 0;` immediately before each `enter()` call (including after `pasteSettleMs` inside `pasteAndEnter` and before any retry `enter()`).
  - Wrap every `enter()` call (attempt-0 pending-paste `enter()`, `pasteAndEnter`'s `enter()`, and retry `pending-enter` `enter()`) with `try { enter(); } catch (error) { this.pendingPastes.set(name, text); throw error; }` so a tmux send failure on retry preserves paste ownership and prevents double-pasting on the next hub retry.
  - **Connectors without `submitBaseline`/`submitCheck`** (Claude, Codex, Kimi, Pi):
    - Keep `pasteAndEnter()`, `retryStartupEnter`, `recordAccepted`, and `turn_active` behavior (comparing `(session.turn_end_seq || 0) === attemptEndSeq`), and return `{ ok: true, turn_end_seq: attemptEndSeq }`.
  - **Connectors with `submitBaseline`/`submitCheck`** (Antigravity):
    - Call `const baseline = adapter.submitBaseline(session, this.pane(name), { midTurn });`.
    - In the verification poll loop:
      - Only short-circuit with `verdict = 'accepted'` on `(session.turn_end_seq || 0) !== attemptEndSeq` when `!midTurn`. When `midTurn` is true, do **not** treat a `turn_end_seq` increment as acceptance (a `Stop` event from the previous turn must not hide pasted text still sitting in the composer).
      - Call `verdict = adapter.submitCheck(session, this.pane(name), baseline, text, { midTurn });`.
    - When `verdict === 'accepted' || verdict === 'inconclusive'`:
      - Clear `pendingPastes`, call `recordAccepted()`, set `session.turn_active = true` and `session.turn_transcript_offset = baseline.transcriptSize ?? 0` if `(session.turn_end_seq || 0) === attemptEndSeq`, and return `{ ok: true, turn_end_seq: attemptEndSeq }`.
    - On retries (`attempt < submitMaxRetries`), keep `pending-enter` (re-send `Enter` without re-pasting, preserving `pendingPastes` on throw) and `dropped` (`pasteAndEnter()`).
- Update `machine/API.md`:
  - Document optional `submit_id` and `mid_turn` (`boolean`) and response `turn_end_seq` on `POST /v1/sessions/:name/submit`.
  - Update the Antigravity connector note (`machine/API.md:107`) to note that per-session `--settings` sets `trustedWorkspaces` and `queuedMessages: "send-immediately"`.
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
    - Keep the transcript `USER_INPUT` check and `!baseline.bound && session.source_transcript` check first.
    - When `baseline.wasBusy` is true:
      - If `!options?.midTurn`, keep existing `return 'accepted';` unchanged.
      - If `options?.midTurn` is true: extract `const extracted = extractInputBox(pane)`.
        - If `extracted !== null && !isEmptyOrPlaceholder(extracted.box) && (baseline.hasPendingText || extracted.box !== baseline.inputBox)`, return `'pending-enter'` so the machine retries `Enter` without re-pasting.
        - If `extracted !== null && isIdleFooter(pane, extracted) && isEmptyOrPlaceholder(extracted.box) && (!baseline.bound || transcriptReadable)`, return `'dropped'` so the machine re-pastes and presses `Enter` on the now-idle pane.
        - Otherwise return `'accepted'` (e.g., composer cleared while busy or pane unreadable).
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
- Add a concise question and answer in `docs/guide/threads.md` explaining **Send now** (while a lead is busy on a turn, tapping **Send now** on a queued message sends it into the running turn at the next step rather than waiting for the turn to end; other queued messages stay queued until the turn finishes) with accurate `Source:` references.
- Add the matching link under **Threads** in `docs/guide/README.md`.
- Update any existing `Source:` line numbers in `docs/guide/*.md` that shifted due to edits in `machine/service.js`, `viewer/app/sessions.js`, or `connectors/agy/machine.js`.
- **Validation:**
  - Verify every `Source:` `file:line` added or updated in `docs/guide/` points to the exact line in the worktree.

### 5. Automated tests

- **Files:** `machine/test/agy-submit-recovery.test.js`, `machine/test/service.test.js`, `machine/test/accounts.test.js`, `viewer/test/app-hub.test.js`
- **`machine/test/accounts.test.js` and `machine/test/service.test.js`**:
  - Update existing `agy` settings assertions to expect `{ trustedWorkspaces: [...], queuedMessages: 'send-immediately' }`.
  - Verify `POST /v1/sessions/:name/submit` forwards `mid_turn: true` and returns `turn_end_seq`.
  - Verify `hook` increments and persists `session.turn_end_seq` and includes `turn_end_seq` in emitted `turn-ended` events.
- **`machine/test/agy-submit-recovery.test.js`**:
  - Mid-turn submit (`midTurn: true`) on a busy `agy` pane where pasted text stays stuck in the input box returns `pending-enter` and retries `Enter` without re-pasting.
  - Mid-turn submit (`midTurn: true`) when a previous-turn `Stop` event arrives while pasted text is still in the composer does **not** short-circuit to `accepted`; it retries `Enter` on the now-idle pane, sets `turn_active = true`, and returns the updated `turn_end_seq`.
  - Mid-turn submit (`midTurn: true`) when a previous-turn `Stop` event arrives and the pasted text was dropped from the now-idle composer returns `dropped` and re-pastes + presses `Enter`.
  - Retry `pending-enter` `Enter` failure at tmux preserves `pendingPastes` so the next retry does not double-paste.
  - Normal submit (`midTurn: false`) and `raw(name, 'Enter')` while `agy` is busy with text in the composer keep existing behavior (`raw` does not reset `turn_transcript_offset`).
- **`viewer/test/app-hub.test.js`**:
  - Verify `sendNow` sends `mid_turn: true` in `POST /v1/sessions/:name/submit`, while normal turn-end `deliver` omits `mid_turn`.
  - Verify that when a previous turn's `turn-ended` event (`turn_end_seq <= min_turn_end_seq`) arrives after `sendNow` succeeds, the hub does **not** mark the lead idle or deliver a second queued message into the new turn; once a newer `turn-ended` (`turn_end_seq > min_turn_end_seq`) arrives, the second queued message is delivered normally.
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

### Round 2 — Changed since Round 1

- Replaced `submitKeys`, `~/.gemini/antigravity-cli/settings.json` lookup, and `M-m` with `queuedMessages: 'send-immediately'` in wheelchair's per-session `agy` `--settings` file (`connectors/agy/machine.js:169`), removing `connectors/contract.js` and Claude/Codex connector changes (Decision #8).
- Gated Antigravity's busy-pane `submitBaseline` (`hasPendingText`) and `submitCheck` (`pending-enter`/`dropped`) behavior on `options?.midTurn === true` so normal submits and `raw()` are unchanged.
- Persisted `session.turn_end_seq` in `machine/service.js`, stopped short-circuiting `midTurn` submit verification on `turn_end_seq` changes, preserved `pendingPastes` on retry `enter()` failures, and returned `turn_end_seq` from `/submit` (Decision #9).
- Added `min_turn_end_seq` stale `turn-ended` filtering in `viewer/app/sessions.js` so a previous turn's completion cannot mark the session idle or release other queued messages into a `Send now` turn (Decision #9).
- Added Spec §4 to document **Send now** in `docs/guide/threads.md` and `docs/guide/README.md` and update shifted `Source:` references.

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: `IDEA.md` confirmed; `PLAN.md` created (`status: planning`); `session leads` checked with no active overlapping threads.
- 2026-12-02: Q1 (steer at next step) and Q2 (per-CLI shortcuts) settled; Watch List emptied; `session leads` rechecked (no overlapping threads); Spec written and `status` set to `ready-for-review`.
- 2026-12-02: Round 1 triaged (9 upheld, 1 rare-path accepted-risk, 1 check-once-built); Spec updated for Round 2 (Decisions #8 and #9).

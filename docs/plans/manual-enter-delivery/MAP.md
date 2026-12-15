# Map: Manual Enter delivery and post-#386 stalls

Checked against: `2265e1195` (`origin/main` and `HEAD`, 2026-12-14).
Related map: [message-delivery-runtime.md](../../maps/message-delivery-runtime.md) (refreshed at `2265e1195`).

## Flow

```text
hub enqueue -> target.queue -> canDeliver() -> deliver()
                                  |
    +-----------------------------+-----------------------------+
    |                             |                             |
enrollable lead            non-lead (Codex/Claude/       legacy / Pi / startup /
(non-Pi)                   Agy/Kimi, ordinary msg)       midTurn / restart_context
    |                             |                             |
deliverEnrolled()          startWatchedDelivery()        POST /v1/sessions/:name/submit
(allowPasteIndicator;      (message-start/v1/submit)     (allowStarting for [wc:role])
 buffered on pre-Enter        |
 failure)                  guard(paste) -> tmux paste-buffer -> pasteDelay(50ms) -> guard(enter)
                                                                                     |
                                  +--------------------------------------------------+
                                  |                                                  |
                        draft matches OR                                   draft_mismatch /
                        freshPaste && (collapsed || wrappedPaste)          screen_unsafe
                                  |                                                  |
                                  v                                                  v
                           send Enter -> poll transcript (60s)            withhold Enter (no_keys=false,
                                  |                                       may_enter=false) -> emit blocked
                           started / unstarted                            -> retain_queue=true + needs card
```

## 1. Queueing in the hub/viewer

- **Startup role messages (`[wc:role]`)**: Not queued in the hub. `machine/service.js:2824-2828` sets `session.pending_initial` and `pollReadiness` (`machine/service.js:3013-3016`) calls `this.submit(session.name, session.pending_initial, { allowStarting: true })` (legacy submit).
- **All hub-queued messages** (user chat to lead, app notices, worker/sub-lead `result`s, `message` between sessions, quiet reminders, follow-ups) enter `target.queue` via `enqueue()` (`viewer/app/sessions.js:1418-1462`) and wait for `canDeliver()` (`viewer/app/sessions.js:1506-1553`).
- **Enrollment by role and provider** (`deliver()`, `viewer/app/sessions.js:2430-2463`):
  - **Enrolled lead input (`lead-input`)**: `isEnrollableLead()` (`viewer/app/lead-input.js:52-59`) enrolls `target.role === 'lead'` for Claude, Codex, Antigravity, and Kimi, and excludes Pi/OpenRouter (`manifest.capabilities?.spend === true`).
  - **Watched non-lead delivery (`message-start/v1`)**: `startWatchedDelivery()` (`viewer/app/sessions.js:2341-2364`) enrolls non-lead sessions (`sub-lead`, `worker`, `designer`, `mapper`, etc.) for ordinary queued messages (`!midTurn`, `!next.restart_context`, `!next.send_now_priority`, `next.source !== 'consultation'`) when `GET /message-start/v1/capability` (`machine/service.js:3776`) returns `supported: true` (Codex, Claude, Antigravity, Kimi).
  - **Legacy `POST /v1/sessions/:name/submit`**: Pi leads, Pi non-leads (Pi has no `observeTerminalState` or `messageStart*`), `midTurn`/`send_now_priority` on non-leads, `restart_context` on non-leads, and `consultation`.

## 2. Machine side: readiness, paste, draft checks, Enter, and retries

- **Watched path (`machine/lib/message-start.js:61-155`, wired at `machine/service.js:3676-3753`)**:
  1. **Pre-paste guard (`:112`)**: `observe()` (`machine/service.js:3719-3726`) checks `eligible` (`status === 'ready'`, no `end_reason`/`compacting`/`prompt_open`/`active_switch`/`archiveInputClosed`), `working === false`, `focused === true`, `readable === true`, and `s.draft === ''`.
  2. **Paste (`:129-138`)**: Sets `a.no_keys = false`, saves durably, runs `tmux load-buffer` + `tmux paste-buffer -p -d`, and waits `this.pasteSettleMs ?? 50` ms (`machine/service.js:575,3732`).
  3. **Post-paste guard (`:140`, `guard()` at `:61-70`)**: Requires `s.draft.trimEnd() === text.trimEnd()`, OR `freshPaste && (s.collapsed === true || s.wrappedPaste === text.trimEnd())`. If neither matches, it returns `'draft_mismatch'`, leaves `a.may_enter = false` (`no_keys = false`), and emits `message-start-verdict` with `state: 'blocked', reason: 'draft_mismatch'`. **Enter is withheld.**
  4. **What happens when Enter is withheld (`viewer/app/message-start.js:102-107,157-166`)**: Because `no_keys !== true`, the hub keeps `target.retain_queue = true` (`target._message_start_gate`), does **not** auto-retry (`bind()` only auto-retries `unstarted` once, `:160`), and posts a `message_start_failed` `needs` card (`viewer/app/sessions.js:2268-2290`). Dismissing the card sets `chain.authorization` for one `user` retry (`:141-165`), which hits `draft_not_empty` -> `standalone` (`enter` mode with `freshPaste = false`, `machine/lib/message-start.js:114-116`)—so it STILL fails with `draft_mismatch` unless the screen draft literally equals `text.trimEnd()`.
  5. **Transcript recovery after manual Enter (`scan()`, `machine/lib/message-start.js:35-59`)**: PR #386 added `canRecoverAttempt`: when `messageStartRecoverDraftMismatch === true` (Codex and Claude only), `queueRetry` (`viewer/app/hub.js:98`, 5 s interval) calls `tickMessageStart` -> `lookup({ scan: true })` (`viewer/app/sessions.js:2315`), which scans the bound transcript even though `may_enter === false`. Once manual Enter starts the turn, `scan()` emits `started`, `finish()` (`viewer/app/message-start.js:74-82`) resolves the alert, records delivery once, and clears `retain_queue`.
- **`lead-input` (`machine/lib/lead-input.js:946-1406`)**:
  - Fresh paste checks `composer.empty === true` (`machine/lib/lead-terminal.js:1293`), pastes, waits 50 ms (`:1107`), and checks `checkComposerForEnterLocked(..., { allowPasteIndicator: true })` (`:1114`) and `!postPasteComposer.empty || postPasteComposer.pasteIndicator` (`:1123`)—it does **not** require `draft === input.text` on fresh paste.
  - If pre-Enter checks fail, `bufferWithoutEnter` sets `disposition: 'buffered'` (`:1203-1222`); buffered retries require exact `preEnterComposer.draft === input.text` (`:1200`).
  - After Enter, if transcript proof is missing after `submitVerifyTimeoutMs` (1000 ms, `:1332`), `rec.reason = 'evidence_pending'` (`:1406`). `leadInputEnterEvidenceOnly` (`:233,1254-1263`) keeps write-ahead Enter intent if `tmux send-keys Enter` returns an error.

## 3. What PR #386 did and where it still withholds Enter

PR #386 (`e5855382e`, `docs/plans/agent-messages-stuck/`) added:
- `wrappedPaste` / `collapsed` (`paste_indicator`) fresh-paste matching in `machine/lib/message-start.js:68` and `connectors/{codex/managed-turn.js,claude/machine.js,agy/machine.js,kimi/machine.js}`.
- `messageStartRecoverDraftMismatch: true` for Codex (`connectors/codex/machine.js:434`) and Claude (`connectors/claude/machine.js:340`).

Where `message-start/v1` **still withholds Enter with `draft_mismatch`**:
1. **Multiline + soft-wrapped messages (all 4 connectors)**:
   - **Codex (`connectors/codex/managed-turn.js:133-140`)**: `wrappedPaste` is either `parts.map(...).join(' ')` (destroys authored `\n` when every continuation line has 2-space indent and `<3` spaces) OR `[parts[0], ...].join('\n')` (inserts `\n` at soft-wrap boundaries). Any message with both an authored `\n` and a soft-wrapped line—such as a worker `result` or multi-paragraph notice—matches neither `draft` nor `wrappedPaste`!
   - **Claude (`connectors/claude/machine.js:246-249`)**: `wrappedPaste` joins all `boxLines` with `' '` (space) and is `undefined` if any line is blank. Any multiline message that also soft-wraps fails both `draft` (extra `\n` at wraps) and `wrappedPaste` (spaces instead of authored `\n`).
   - **Antigravity (`connectors/agy/machine.js:26-34`)** and **Kimi (`connectors/kimi/machine.js:200-207`)**: Same 2-space-indent `wrappedPaste` dilemma as Codex.
2. **Truncated or scrolled composers**: Codex (`connectors/codex/managed-turn.js:128-130`) and Kimi (`connectors/kimi/machine.js:195-197`) omit both `draft` and `wrappedPaste` whenever `raw` ends with `…`; Claude (`connectors/claude/machine.js:251`) reads only the prompt line if `bottomRule === -1`.
3. **50 ms paste settle race (`machine/service.js:575,3732`)**: If the TUI has not finished rendering the pasted text within 50 ms of `tmux paste-buffer -p`, `observe()` reads an empty or partial `draft` and emits `draft_mismatch`.
4. **Unrecognized status/footer lines**: Codex's `CODEX_MODEL_STATUS_RE` (`connectors/codex/managed-turn.js:40`) requires `^ {2}GPT-`; if `hasComposerFooter` is false, `wrappedPaste` is not computed.

## 4. Per-provider differences

| Provider | Lead path | Non-lead path | Draft `…` / paste indicator | `messageStartRecoverDraftMismatch` |
|---|---|---|---|---|
| **Codex / GPT** | `lead-input` + `managed-turns` | `message-start/v1` | `…` drops draft; `[pasted ...]` -> `collapsed` | `true` (`connectors/codex/machine.js:434`) |
| **Claude** | `lead-input` | `message-start/v1` | `[Pasted text ...]` / `[+N lines]` -> `collapsed` | `true` (`connectors/claude/machine.js:340`) |
| **Antigravity** | `lead-input` | `message-start/v1` | `[Pasted ...]` / `[+N lines]` -> `collapsed` | **absent** (`false`) |
| **Kimi** | `lead-input` | `message-start/v1` | `…` drops draft; `[pasted ...]` -> `collapsed` | **absent** (`false`) |
| **Pi / OpenRouter** | **legacy `submit`** (`capabilities.spend`) | **legacy `submit`** (no `messageStart*`) | No `observeTerminalState` | N/A |

## 5. Incidents explained from code

- **Codex sub-lead `draft_mismatch`, one manual Enter started one turn, five later held results reached it once each after long delays**:
  1. The worker result (multiline + soft-wrapped, or `…` / 50 ms settle) failed `guard(..., 'enter', true)` at `machine/lib/message-start.js:67-69,140` after `paste-buffer` (`no_keys = false, may_enter = false`).
  2. Machine emitted `message-start-verdict` `{ state: 'blocked', reason: 'draft_mismatch' }` (`machine/lib/message-start.js:17-34,141`).
  3. Hub (`viewer/app/message-start.js:102-107`) left `target.retain_queue = true`, holding all 5 later results behind `canDeliver()` (`viewer/app/sessions.js:1527`), and raised `message_start_failed`.
  4. Manual Enter started the turn in Codex. On `queueRetry` (5 s, `viewer/app/hub.js:98`), `tickMessageStart` -> `lookup({ scan: true })` (`viewer/app/sessions.js:2315`) ran `scan()` (`machine/lib/message-start.js:39-58`), which matched the Codex rollout transcript via `messageStartRecoverDraftMismatch: true` (`connectors/codex/machine.js:434`), emitted `started`, settled the first result once, and released `retain_queue`.
  5. The 5 later results then serialized one turn at a time (`canDeliver` waits for `turn_ended`), each subject to `queueRetry` / `idleTurnGraceMs` (20 s, `machine/service.js:3110`) / `WINDOW_MS` (60 s) or repeated `draft_mismatch` / `idle-blocked` holds.
- **Claude sub-lead `draft_mismatch`**:
  - `extractClaudeComposer` (`connectors/claude/machine.js:246-249`) cannot match a payload that has both authored `\n` and soft-wrapped lines (or blank lines with wraps, or missing `bottomRule`), or if the paste takes >50 ms to render (`pasteSettleMs`). `guard()` emits `blocked` (`draft_mismatch`) and withholds Enter.
- **Message-start alerts for an Antigravity worker**:
  - `connectors/agy/machine.js` **omits `messageStartRecoverDraftMismatch: true`**, so any `draft_mismatch` (from multiline+wrap in `extractInputBox`, `connectors/agy/machine.js:26-34`, or 50 ms settle), `screen_unsafe`, or `interrupted_before_enter` is **never** recovered from the transcript by `scan()` (`machine/lib/message-start.js:35-36,48-49`)—even after manual Enter—and stays stuck at `message_start_failed`.
  - Additionally, if Enter *is* sent (`may_enter: true`), `sample()` (`machine/lib/message-start.js:168-186`) emits `unstarted` (`window_elapsed`) after `WINDOW_MS` (60 s) if `USER_INPUT` has not appeared/matched in `source_transcript` or if `working` is false across the 10 s sample cadence (`machine/service.js:3677`).

## 6. Busy-to-idle handoff, browser terminal takeover, restarts, and user drafts

- **Busy-to-idle**: `canDeliver()` (`viewer/app/sessions.js:1545`) blocks ordinary delivery while `target.turn_ended === false`. Turn end arrives via Stop hook (`machine/service.js:6232+`) or `idleTurnState` after `idleTurnGraceMs` (20 s, `machine/service.js:3110`), which triggers `deliver()`.
- **Browser terminal takeover**: `terminal-typing.js:168,208-209` sets `typing_takeover` and throws `409 typing_paused` (`assertUnattended`) for unattended writers while active. `messageStartController` (`machine/service.js:3695-3697`) blocks automatic `message-start` retries (`terminal_taken_over`, `machine/lib/message-start.js:109-110`) if `typing_takeover.stamp` changed after an attempt with `no_keys === false`.
- **Restarts**: On machine restart, `machine/service.js:1033-1039` runs `messageStartController().recover()`, converting `watching` attempts with `!may_enter` to `blocked` (`interrupted_before_enter`, `machine/lib/message-start.js:208`) and replaying verdicts via `spool/events/`. `lead-input` replays `pending_candidates` (`machine/service.js:1059-1060`).
- **Queue order & user drafts**: `target.queue` preserves FIFO order (`enqueue` inserts before unreserved `follow_update`s, `viewer/app/sessions.js:1450-1454`); `retain_queue = true` pins the head until settled. Pre-paste `draft === ''` protects existing user drafts from being overwritten.

## 7. Alerts (`quiet.js`, `delivery-checks.js`, `message-start.js`)

- **`message_start_failed` (`viewer/app/sessions.js:2274`)**: Raised on `blocked` (`no_keys !== true`), `unstarted` (60 s), `unavailable`, or `stopped`; replaces any `prompt_stuck` card (`:2276-2277`).
- **`prompt_stuck` (`viewer/app/delivery-checks.js:7-26,35-38`)**: Raised by `sampleActivity` (`idle-blocked`: `prompt`, `model_picker`, `draft`, `unknown`) only when `target.queue?.length` is non-empty and `!target._message_start?.alert`. Stale samples (`turn_started_at > sampledAt`, `:33`) are ignored.
- **`quiet_agent` (`viewer/app/quiet.js:9,27-33`)**: `isQuiet()` requires `live`, `owes_reply`, `turn_ended`, **`!s.queue?.length`**, `!s.permission_open`, `!s.needs_open`, and no waiting child (`waiting()`). Thus a session with a queued/stuck message, a busy agent (`!turn_ended`), or an ended session (`!live`) never triggers `quiet_agent`.

## 8. Live diagnostics on hearth

- **Hub state**: Thread JSON under `<hubStateDir>/threads/<id>.json` (`target.queue`, `target._message_start`, `target.retain_queue`, `target.prompt_hold`, `target.lead_input`).
- **Machine state**: `<machineStateDir>/message-start/<sha256(session_instance)>.json` (`chains`, `attempts`, `may_enter`, `no_keys`, `verdicts`); `<machineStateDir>/spool/events/` and `spool/rejected/`; machine route `GET /v1/sessions/:name/message-start/v1/status?version=1&session_instance=...&chain_id=...&attempt_id=...&scan=1` (`machine/service.js:7583`); `GET /v1/lead-input/:name/status` (`machine/service.js:7694`).
- **Logs**: `journalctl --user -u wheelchair-machine` and `journalctl --user -u wheelchair-viewer`.

## What was not looked at

- Live logs or live thread/machine state files on hearth.
- `viewer/app/lead-recovery.js` and `machine/lib/structured-turns.js` internals.
- `viewer/app/typing-transfers.js` transfer reconciliation details.

## Gaps vs related threads

- **Recover terminal message delivery**: **Open.** Post-paste `draft_mismatch` in `machine/lib/message-start.js:68,140-141` still withholds Enter on multiline+wrapped payloads, `…` truncation, and slow (>50 ms) paste echo, and `viewer/app/message-start.js:157-165` has no automatic retry for `blocked`.
- **Recover a held lead draft safely**: **Open.** `machine/lib/lead-input.js:1199-1200` requires exact `preEnterComposer.draft === input.text` on buffered retries (failing on wrapped/collapsed drafts), and non-lead `draft_mismatch` retries hit `standalone` exact-draft matching (`machine/lib/message-start.js:114-116`).
- **Recover browser terminal draft submission**: **Open.** `typing_takeover` pauses unattended writers and blocks automatic `message-start` retries (`machine/service.js:3695-3697`, `machine/lib/message-start.js:109-110`); drafts left or submitted via browser terminal keys are not reconciled into `message-start`.
- **Recover uncertain chat after terminal typing**: **Open.** `typing_takeover` during/after `lead-input` or `legacy` submit (`machine/service.js:4554,4564`, `viewer/app/sessions.js:2409-2415`) still leaves `submission outcome is uncertain` (`503`) / `terminal_taken_over` holds requiring manual recovery.
- **Fix Antigravity's early handoff to queued messages**: **Open.** `connectors/agy/machine.js:461-482` (`idleTurnState`) and `870-880` (`verifyStructuredStop`) can treat a turn as ended on idle footer/transcript checks, and `connectors/agy/machine.js` lacks `messageStartRecoverDraftMismatch: true` for recovering missed/withheld starts.
- **Fix stalled follow-up messages to idle designer**: **Open.** Designer (`role: 'designer'`) uses `message-start/v1` (`viewer/app/sessions.js:2341`), so any `draft_mismatch` or `unstarted` sets `retain_queue = true` and stalls all follow-up messages.
- **Enroll Pi lead input in durable delivery**: **Open.** `viewer/app/lead-input.js:49-58` excludes Pi/OpenRouter (`manifest.capabilities?.spend === true`), and `connectors/pi/machine.js` lacks `leadInput*`, `observeTerminalState`, and `messageStart*`.
- **Recover when Codex misses its first hook**: **Partially covered / open.** Leads have `idleTurnState` (`machine/service.js:3095-3135`) and `refreshPendingInitializeReceipt` (`:3144`), but non-lead `idleTurnState` (`:3131-3134`) requires `s.turn_active`, and `[wc:role]` startup (`:2824,3015`) uses legacy `submit` without `message-start` tracking.

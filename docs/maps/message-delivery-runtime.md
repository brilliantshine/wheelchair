# Map: message delivery runtime

Checked against: `2265e1195` (`origin/main` and `HEAD`, 2026-12-14).
Files covered: `viewer/app/sessions.js`, `viewer/app/message-start.js`, `viewer/app/lead-input.js`, `viewer/app/delivery-checks.js`, `viewer/app/quiet.js`, `viewer/app/hub.js`, `machine/service.js`, `machine/lib/message-start.js`, `machine/lib/lead-input.js`, `machine/lib/lead-terminal.js`, `machine/lib/terminal-typing.js`, `connectors/message-start-evidence.js`, `connectors/codex/managed-turn.js`, `connectors/codex/machine.js`, `connectors/claude/machine.js`, `connectors/agy/machine.js`, `connectors/kimi/machine.js`, `connectors/pi/machine.js`.

## Flow

```text
startup role message -> machine pending_initial -> legacy submit(allowStarting) -> tmux paste + Enter

hub enqueue -> target.queue -> canDeliver gate -> deliver()
                                  |
          +-----------------------+-----------------------+
          |                       |                       |
   enrollable lead         non-lead (supported)     legacy / Pi / midTurn /
   (non-Pi lead)           (Codex/Claude/Agy/Kimi)  restart_context / consultation
          |                       |                       |
   deliverEnrolled()       startWatchedDelivery()   POST /v1/sessions/:name/submit
   POST /v1/lead-input/    POST /message-start/     (tmux paste + Enter + baseline)
     :name/submit            v1/submit
          |                       |
   guard + paste + Enter   guard(paste) -> paste -> pasteDelay(50ms) -> guard(enter)
   (no exact-draft check      |                                            |
    on fresh paste;           | draft_mismatch / screen_unsafe             | match / collapsed / wrappedPaste
    exact on buffered)        v                                            v
                           withhold Enter (blocked)                    send Enter -> poll transcript (60s)
                           set retain_queue + needs card               -> started / unstarted
```

## Queueing and protocol selection

1. **Startup role messages (`[wc:role]`)** do not go through the hub queue: `machine/service.js:2824-2828` stores `session.pending_initial`, and `pollReadiness` (`machine/service.js:3013-3016`) calls `this.submit(session.name, session.pending_initial, { allowStarting: true })` once `readyText` matches.
2. **Hub-queued messages** enter `target.queue` via `enqueue()` (`viewer/app/sessions.js:1418-1462`) and are dispatched by `deliver()` (`viewer/app/sessions.js:2366`) when `canDeliver()` (`viewer/app/sessions.js:1506-1553`) passes (`target.live`, `target.ready`, `target.turn_ended || midTurn`, no `retain_queue`, `prompt_hold`, `permission_open`, `needs_open`, `compacting`, `switching`, `recovery`, `restart_hold`, completion hold, or succession/archive/follow-update blocks).
3. **Protocol routing inside `deliver()` (`viewer/app/sessions.js:2430-2463`)**:
   - **Enrolled lead input (`lead-input`)**: `isEnrollableLead()` (`viewer/app/lead-input.js:52-59`) enrolls `role === 'lead'` for all providers except Pi/OpenRouter (`manifest.capabilities?.spend === true`). Routed to `deliverEnrolled()` (`viewer/app/sessions.js:1637`).
   - **Watched non-lead delivery (`message-start/v1`)**: `startWatchedDelivery()` (`viewer/app/sessions.js:2341-2364`) claims non-lead, non-`midTurn`, non-`restart_context`, non-`send_now_priority`, non-`consultation` messages when `GET /message-start/v1/capability` returns `supported: true` (true for Codex, Claude, Antigravity, Kimi; false for Pi, which lacks `observeTerminalState` and `messageStartBoundary`/`messageStartEvidence` per `connectors/README.md:81`).
   - **Legacy `POST /v1/sessions/:name/submit`**: handles Pi leads, Pi non-leads, `midTurn`/`send_now_priority`, `restart_context` on non-leads, and `consultation`.

## Machine paste, draft checks, Enter, and retries

- **`message-start/v1` (`machine/lib/message-start.js:61-155`)**:
  - Pre-paste `guard(session, pane, text, 'paste', false)` (`:112`) requires `eligible`, `working === false`, `focused === true`, `readable === true`, and `s.draft === ''` (or, for retries when `draft_not_empty`, `guard(..., 'enter', false)` requires exact `s.draft.trimEnd() === text.trimEnd()`).
  - After `deps.paste` (`tmux paste-buffer -p -d`) and `deps.pasteDelay()` (`this.pasteSettleMs ?? 50` ms, `machine/service.js:575,3732`), post-paste `guard(session, pane, text, 'enter', !standalone)` (`:140`) requires `s.draft.trimEnd() === text.trimEnd()` OR (`freshPaste && (s.collapsed === true || s.wrappedPaste === text.trimEnd())`). Otherwise it returns `'draft_mismatch'`, withholds Enter (`may_enter` stays `false`, `no_keys` is `false`), and emits `blocked` (`draft_mismatch`).
  - On the hub (`viewer/app/message-start.js:102-107`), `blocked` with `no_keys !== true` does **not** clear the queue or auto-retry (`bind()` at `:157-165` only auto-retries `unstarted`, not `blocked`); it posts a `message_start_failed` `needs` card and holds `target.retain_queue = true`.
  - **Post-paste recovery (`scan()`, `machine/lib/message-start.js:35-59`)**: When `messageStartRecoverDraftMismatch === true` (Codex `connectors/codex/machine.js:434`, Claude `connectors/claude/machine.js:340`; **absent** on Antigravity and Kimi), `status?scan=1` checks the bound transcript for `no_keys === false` attempts even when `may_enter === false`. A manual Enter that starts the turn settles the chain as `started`, closes the alert, and releases `retain_queue`.
- **`lead-input` (`machine/lib/lead-input.js:946-1406`)**:
  - Fresh paste requires empty composer (`checkComposerForPasteLocked`, `machine/lib/lead-terminal.js:1281-1295`), pastes, waits `pasteSettleMs` (50 ms), then checks `checkComposerForEnterLocked(..., { allowPasteIndicator: true })` (`:1114`) and `!postPasteComposer.empty || postPasteComposer.pasteIndicator` (`:1123`)—it does **not** compare `draft === input.text` on fresh paste.
  - Buffered retries (`isRetryBuffered`) require `preEnterComposer.draft === input.text` (`:1199-1200`). If Enter cannot run, `bufferWithoutEnter` sets `disposition: 'buffered'` and the hub retries on `queueRetry` (`viewer/app/hub.js:98,190-195`, 5 s interval). If Enter runs and transcript proof is not yet present after `submitVerifyTimeoutMs` (1000 ms, `:1332`), `rec.reason = 'evidence_pending'` (`:1406`).

## Alerts

- **Message-start alerts (`viewer/app/message-start.js:64-73,101-110`, `viewer/app/sessions.js:2268-2295`)**: Raised on `blocked` (when `no_keys !== true`), `unstarted` (after `WINDOW_MS` 60 s, `:6`), `unavailable`, or `stopped`. Replaces any `prompt_hold` card (`viewer/app/sessions.js:2276-2277`).
- **Idle-blocked screen alerts (`viewer/app/delivery-checks.js:7-57`)**: `sampleActivity` (`machine/service.js:3161`) emits `idle-blocked` (`prompt`, `model_picker`, `draft`, `unknown`), which posts `prompt_stuck` only when `!target._message_start?.alert` (`delivery-checks.js:36`) and `target.queue?.length` (`:9`).
- **Quiet-session alerts (`viewer/app/quiet.js:5-88`)**: `isQuiet` (`:9`) requires `watched(s)` (`live`, `started_by`, non-lead role), `owes_reply`, `turn_ended`, `!s.queue?.length`, `!s.permission_open`, `!s.needs_open`, and no waiting child (`waiting()`). Sends agent reminder -> starter reminder -> `quiet_agent` `needs` card.

## What was not checked

- `viewer/app/lead-recovery.js` internals for GPT downgrade recovery.
- `machine/lib/structured-turns.js` structured Stop verification details beyond `message-start` / `lead-input` boundaries.
- `viewer/app/follow-through.js` and `viewer/app/project-follow-delivery.js` internals.

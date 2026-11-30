---
slug: session-compaction
status: verifying
created: 2026-11-30
---

# Session compaction settings

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all settled.)*

## Watch List

*(Empty — all items settled.)*

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Skip designer mockups for Settings compaction controls. | The controls reuse existing Settings page category and input styling; no new screen or visual layout is introduced. | defaulted |
| D2 | Trigger Antigravity Gemini compaction only between turns when the session is idle and unheld, before delivering the next queued message, with a loop guard so compaction never re-triggers back-to-back without a new turn. | Avoids interrupting active tool loops, racing with incoming messages, or infinite compact loops. | defaulted |
| D3 | Pass a short preservation hint to Antigravity `/compact` (superseded by D8). | Initial assumption before live CLI probe. | defaulted |
| D4 | Use per-tool compaction token limits in Settings: Antigravity Gemini defaults to `160000` (160k); Claude and Codex default to `null` (tool default) until configured. Each tool can be cleared/set to tool default or given an explicit token limit. | Gemini is the only tool crossing a 200k pricing cliff today; per-tool limits let Claude and Codex stay on defaults or use their own caps without being forced to 160k. | user |
| D5 | Overlap with e2552a8c5239: keep this plan as it is; shared work is editing Settings (`viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/pages/settings.js`) and `machine/service.js`, which e2552a8c5239 is doing only for its own `auto_update` fields and Updates section (not compaction or shared Settings refactoring) (overlap card 35b2085b-d57f-44b6-9968-35c87638bf10). | Both features add independent fields and sections with no behavioral overlap. | user |
| D6 | Apply each tool's configured compaction limit to all sessions launched on that tool (every role), not only long-lived roles. | Simpler and more predictable; small one-shot sessions never hit the threshold anyway, and runaway workers/verifiers are protected too. | user |
| D7 | Keep compaction silent in the background (Settings controls only; no manual Compact button on Agents and no thread chat cards). | Solves the quota burn automatically without adding manual chores or thread clutter. | user |
| D8 | Supersedes D3: send bare `/compact` (no trailing text) to Antigravity Gemini. | Live probe against `agy` confirmed bare `/compact` writes `USER_INPUT` + `CHECKPOINT` (`status: "DONE"`) and returns cleanly to `? for shortcuts` without generating an extra reply turn, whereas `/compact <text>` triggers an unwanted `PLANNER_RESPONSE` turn immediately afterward. | defaulted |
| D9 | Declare compaction metadata and `capabilities.runtimeCompact` on connector manifests so hub, machine, and Settings dispatch dynamically with zero hardcoded tool names outside `connectors/`. | Satisfies `connectors/README.md` dispatch rules and `machine/test/name-guard.test.js`. | review-round-1 |
| D10 | Keep the simplified hold-until-idle compaction design (hold `session.compacting` until `compactReady` is true, cancelling with `Escape` on timeout/error) and continue plan review. | Confirmed by user after 3-round review check-in; resets review budget. | user |

## Spec

```mermaid
flowchart TD
  A[User sets per-tool token limit in Settings] --> B{Tool compaction mode?}
  B -- launch (Claude, Codex) --> C[Pass native limit flag at session start]
  B -- runtime (Antigravity) --> D[Session finishes a turn]
  D --> E{Context tokens at or above limit?}
  E -- no --> F[Deliver any queued messages]
  E -- yes --> G[Hold queue and return Stop reply]
  G --> H[Wait for idle pane and send /compact]
  H --> I{Checkpoint done and pane idle?}
  I -- yes --> J[Clear hold and deliver queued messages]
  I -- timeout or error --> K[Send Escape + Ctrl-U and wait for idle]
  K --> J
```

### 1. Connector metadata, registry, and contract

**Files:** `connectors/contract.js`, `connectors/README.md`, `connectors/agy/manifest.js`, `connectors/claude/manifest.js`, `connectors/codex/manifest.js`, `connectors/kimi/manifest.js`, `connectors/pi/manifest.js`, `connectors/registry.json`, `machine/test/connectors-contract.test.js`

- **Manifest capability (`capabilities.runtimeCompact`):**
  - Add boolean `runtimeCompact` to `CAPABILITIES` in `connectors/contract.js`:
    ```js
    runtimeCompact: ['contextTokens', 'compactCommand', 'compactReady', 'compactAccepted', 'compactState']
    ```
  - In `connectors/contract.js` `validate()`, also require `typeof mod.submitBaseline === 'function'` whenever `manifest.capabilities.runtimeCompact` is true.
  - Set `capabilities.runtimeCompact: true` in `connectors/agy/manifest.js` and `false` in `claude`, `codex`, `kimi`, and `pi` manifests.
  - Update the existing idle-state test in `machine/test/connectors-contract.test.js:95-106` (which strips `submitBaseline` from a clone of `agy` while keeping `idleTurnState`): set `capabilities.runtimeCompact: false` on its modified manifest fixture **and** delete the five `runtimeCompact` methods (`contextTokens`, `compactCommand`, `compactReady`, `compactAccepted`, `compactState`) from the cloned machine module (since `connectors/contract.js:36-37` forbids capability methods when the capability flag is false), and add a contract test verifying `runtimeCompact: true` requires `submitBaseline` and all five runtime-compact methods.
- **Manifest settings metadata (`settings.compaction`, optional):**
  - Validate in `connectors/contract.js` when present: an object `{ mode, defaultLimit, min, max, placeholder, note }` where:
    - `mode`: `'runtime'` | `'launch'` (`mode === 'runtime'` requires `capabilities.runtimeCompact === true`; `capabilities.runtimeCompact === true` requires `settings.compaction?.mode === 'runtime'`).
    - `min`, `max`: positive integers with `min <= max`.
    - `defaultLimit`: `null` or an integer in `[min, max]`.
    - `placeholder`, `note`: non-empty strings.
  - Define `settings.compaction` on the three supporting manifests (omitted on `kimi` and `pi`):
    - `connectors/agy/manifest.js` (`provider: 'gemini'`): `{ mode: 'runtime', defaultLimit: 160000, min: 100000, max: 1000000, placeholder: 'Tool default (~510k)', note: 'Compacts between idle turns to stay below the 200k long-context zone. Changes apply at the next idle turn.' }`
    - `connectors/claude/manifest.js` (`provider: 'claude'`): `{ mode: 'launch', defaultLimit: null, min: 100000, max: 1000000, placeholder: 'Tool default', note: 'Sets Claude\'s auto-compact window size (--autocompact); Claude compacts slightly before this number. Applies to new sessions.' }`
    - `connectors/codex/manifest.js` (`provider: 'gpt'`): `{ mode: 'launch', defaultLimit: null, min: 100000, max: 1000000, placeholder: 'Tool default (~245k)', note: 'Sets Codex\'s model_auto_compact_token_limit. Applies to new sessions.' }`
  - Regenerate `connectors/registry.json` by running `node connectors/export.js` after editing manifests.
  - Document `capabilities.runtimeCompact` and `settings.compaction` in `connectors/README.md`.
- **Zero hardcoded tool names outside `connectors/`:**
  - All code in `viewer/app/`, `viewer/pages/`, and `machine/` discovers compaction-capable providers, their defaults, bounds, modes, and UI text solely from `connectors.list()` / `connectors.byProvider(provider)` on the server and `window.WHEELCHAIR_TOOLS` (served by `/wheelchair/assets/tools.js`, which exposes manifests with `install` removed) in the browser.
- **Targeted validation:**
  - `node connectors/export.js --check`
  - `node --test machine/test/connectors-contract.test.js machine/test/name-guard.test.js`

### 2. Settings model, API, and UI

**Files:** `viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/pages/settings.js`, `viewer/test/app-settings.test.js`, `viewer/test/app-settings.spec.js`

- **Schema & defaults (`viewer/app/settings.js`):**
  - Derive the supported compaction providers dynamically from `connectors.list().filter(m => m.settings?.compaction)`.
  - Add `compaction_limits` to `defaults()` with `{ [m.provider]: m.settings.compaction.defaultLimit }` for each compaction-capable connector (yielding `{ gemini: 160000, claude: null, gpt: null }` from the manifests' `provider` fields).
  - `normalize(saved)` builds `compaction_limits` for every compaction-capable connector: preserves `null` or an integer within `[min, max]`, and falls back missing or invalid persisted values to `defaultLimit`.
  - `describe(hub)` includes `compaction_limits: settings.compaction_limits` in the returned settings snapshot.
- **Preferences route (`viewer/app/routes.js`):**
  - In `PUT /settings/preferences`, accept optional `body.compaction_limits`:
    - Must be a plain object whose keys are a subset of compaction-capable providers (reject non-object or unknown provider keys with HTTP 400).
    - Each provided key's value must be `null` or an integer in `[min, max]` for that connector (reject non-integers, NaN, strings, booleans, or out-of-range values with HTTP 400 naming the valid range).
    - Merge only the provided keys into `value.compaction_limits` (preserving untouched providers) and return `compaction_limits: value.compaction_limits` in the 200 response.
- **Settings UI (`viewer/pages/settings.js`):**
  - Add `'compaction'` to the `'usage'` category (`"Usage and balancing": ['usage', 'balancing', 'compaction']`) and include `compaction_limits` in `blockSlice('compaction', d)`.
  - Track `compactionDraft` and `compactionBaseline` (modeled on `balDraft` / `balBaseline`) and wire `'compaction'` into `blockDirty`, `resetCleanDraft`, `enterBlocks`, and `loadLatest` so unsaved drafts are protected from live-refresh overwrites both while the category is open and when reopening it after an external change (showing `Updated elsewhere.` if dirty, or refreshing cleanly if clean).
  - Render a **Session compaction** block iterating over `(window.WHEELCHAIR_TOOLS || []).filter(t => t.settings?.compaction)`:
    - Brief section note contrasting live vs launch behavior: runtime compaction changes take effect at the next idle turn, while launch-time limits apply to newly started sessions (and persist across account switches).
    - One input row per tool showing `t.label`, `t.settings.compaction.placeholder`, `t.settings.compaction.note`, and formatted value (display `160k` when an exact multiple of 1,000, `1m` for `1000000`, else the integer; empty string for `null`).
    - Input parsing on Save: blank/whitespace -> `null`; plain integer or `k`/`K`/`m`/`M` shorthand (e.g. `160k` -> `160000`, `1m` -> `1000000`); inline validation error if unparseable or outside `[min, max]`.
    - On Save, compute only the provider keys whose parsed value differs from `compactionBaseline` and send `{ compaction_limits: changedKeys }` via `PUT /settings/preferences` inside `withLocalWrite` / `withMutationRequest` (so saving one tool's limit never overwrites another tab's edit to a different tool).
- **Tests:** Add unit tests in `viewer/test/app-settings.test.js` (defaults, normalization, partial merge, 400 validation) and browser tests in `viewer/test/app-settings.spec.js` (rendering, shorthand parsing, diff-only save, dirty-draft live-refresh).
- **Targeted validation:**
  - `node --test viewer/test/app-settings.test.js`
  - `npm --prefix viewer run test:browser -- app-settings.spec.js`

### 3. Launch-time native compaction limits (`mode === 'launch'`)

**Files:** `viewer/app/sessions.js`, `machine/service.js`, `connectors/claude/machine.js`, `connectors/codex/machine.js`, `machine/test/session-compaction.test.js` *(new)*

- **Hub -> Machine start payload (`viewer/app/sessions.js`):**
  - In `startSession`, check the connector's manifest (`connectors.byProvider(provider)`). Only when `manifest.settings?.compaction?.mode === 'launch'`, include `compaction_limit: settings.compaction_limits?.[provider] ?? null` in `startBody` (for all roles per D6). Runtime-compaction connectors (`agy`) and unsupported connectors omit `compaction_limit` from `startBody` so there is a single source of truth for each mode (hub live settings for `runtime`, launch session option for `launch`).
- **Machine start & switch persistence (`machine/service.js`):**
  - In `startOptions(input)`, validate `compaction_limit`: accept `undefined`/`null` (-> `null`) or an integer within the connector's `settings.compaction` `[min, max]` bounds (reject invalid values with HTTP 400).
  - Persist `compaction_limit` on the `session` record in `startIn()` and preserve it across `runSwitch()` when switching accounts.
- **Claude connector (`connectors/claude/machine.js`):**
  - In `command(input, session, worktree, context)`, when `Number.isInteger(session.compaction_limit)`, add `'--autocompact', String(session.compaction_limit)` to `argv`. When `null`/absent, omit `--autocompact`.
- **Codex connector (`connectors/codex/machine.js`):**
  - In `command(input, session, worktree, context)`, when `Number.isInteger(session.compaction_limit)`, add `'-c', \`model_auto_compact_token_limit=${session.compaction_limit}\`` to `argv` **before** `projectStart` (so it is not redacted as an MCP secret and precedes `resume <thread_id>`). When `null`/absent, omit it.
- **Tests:** Create `machine/test/session-compaction.test.js` covering launch flags (`--autocompact`, `-c model_auto_compact_token_limit=...`), redaction safety, `runSwitch()` preservation, and validation of out-of-range limits.
- **Targeted validation:**
  - `node --test machine/test/char-lib-argv.test.js machine/test/char-redaction.test.js machine/test/session-compaction.test.js`

### 4. Runtime compaction mechanics for Antigravity (`mode === 'runtime'`)

**Files:** `connectors/agy/machine.js`, `connectors/agy/hub.js`, `machine/service.js`, `machine/API.md`, `machine/test/session-compaction.test.js` *(new)*, `viewer/test/app-chat.test.js`

- **Context token measurement (`connectors/agy/machine.js`):**
  - `contextTokens(session)`:
    - Returns `null` if `!session.source_transcript` or unreadable.
    - Streams `session.source_transcript` in 64 KiB chunks (like `idleTurnState`), ignoring malformed JSON lines.
    - Tracks the latest `PLANNER_RESPONSE` token total `(Number(row.input_tokens) || 0) + (Number(row.cache_read_tokens) || 0)` **after the latest `CHECKPOINT` row**. Whenever a `CHECKPOINT` row is seen, reset the tracked total to `null`. Return the final positive integer or `null`.
  - In `onTurnEnded(session, event)`, when the turn is accepted (not `{ ignored: true }`), compute `context_tokens = module.exports.contextTokens(session)` and return `{ ...(context_tokens != null ? { context_tokens } : {}) }`.
  - In `machine/service.js` (`hook()`), when `adapter.onTurnEnded` returns a positive integer `result.context_tokens`, attach `context_tokens` to the forwarded `turn-ended` event and store `current.context_tokens`.
- **Idle readiness, command, acceptance, and completion check (`connectors/agy/machine.js`):**
  - `compactCommand()` returns `'/compact'` (bare `/compact`, per D8).
  - `compactReady(session, pane)`: returns `true` iff `Boolean(session.source_transcript)` and `statSize(session.source_transcript) !== null` and `extracted = extractInputBox(pane)` is non-null and `isIdleFooter(pane, extracted)` and `!isWorkingPane(pane, extracted)` and `isEmptyOrPlaceholder(extracted.box)`.
  - `compactAccepted(session, pane, baseline)`:
    - Reads complete lines appended to `session.source_transcript` past `baseline.transcriptSize`; if any parsed row has `type === 'USER_INPUT'` or `type === 'CHECKPOINT'`, returns `'accepted'`.
    - Else inspects `pane` (`extracted = extractInputBox(pane)`): if `isWorkingPane(pane, extracted)` (safe because `compactReady` guaranteed `baseline.wasIdle === true`), returns `'accepted'`.
    - Else if `extracted === null`, returns `'inconclusive'`.
    - Else if `!isEmptyOrPlaceholder(extracted.box)`, returns `'pending-enter'`.
    - Else if `isIdleFooter(pane, extracted)` and transcript was readable, returns `'dropped'`.
    - Else returns `'inconclusive'`. (Never accepts on `baseline.wasBusy`.)
  - `compactState(session, pane, baseline)`:
    - Checks `pane` first: if `onboarding.some(s => pane.includes(s))` or `module.exports.promptText(pane)`, returns `'failed'`.
    - Reads bytes appended to `session.source_transcript` after `baseline.transcriptSize` (complete lines only). If the transcript is transiently unreadable (`ENOENT`/I/O error), returns `'running'` (never releases early while the CLI may still be compacting). If `size < baseline.transcriptSize`, returns `'failed'`.
    - Checks whether a row with `row.type === 'CHECKPOINT' && row.status === 'DONE'` appeared after `baseline.transcriptSize`.
    - Returns `'done'` when `CHECKPOINT` (`status: 'DONE'`) appeared after `baseline.transcriptSize` **and** `extracted !== null && isIdleFooter(pane, extracted) && !isWorkingPane(pane, extracted) && isEmptyOrPlaceholder(extracted.box)`.
    - Returns `'running'` otherwise.
- **Machine compaction endpoint & lifecycle (`machine/service.js`, `machine/API.md`):**
  - Add `POST /v1/sessions/:name/compact` (authenticated like `/v1/sessions/:name/submit`; documented in `machine/API.md`).
  - Validates the session is managed, live, `status === 'ready'`, `!session.end_reason`, `!session.turn_active`, `!session.compacting`, and `connectors.manifest(session.cli)?.capabilities.runtimeCompact` is true (else HTTP 409).
  - Serializes through `this.submitQueues` (same per-session queue as `submit()`).
  - Inside the serialized step:
    - Re-checks `ready && !end_reason && !turn_active && !compacting`.
    - **Idle gate before paste:** polls `adapter.compactReady(session, this.pane(name))` up to `this.compactIdleWaitMs ?? 5000` ms (every 100ms) so `/compact` is never pasted while the prior Stop hook is still settling or the composer has text. If still not ready, returns HTTP 409 `'session is not idle'`.
    - Captures `baseline = adapter.submitBaseline(session, this.pane(name))`.
    - **Record `session.compacting` before pasting:** sets `session.compacting = { started_at: Date.now(), baseline_size: baseline.transcriptSize, cancelling: false, error: null }` and persists sessions **before** pasting `/compact` and sending Enter, so any Stop error, permission prompt, or machine restart immediately after Enter is already guarded.
    - Pastes `adapter.compactCommand()` (`'/compact'`) and sends Enter, verifying acceptance via `adapter.compactAccepted(session, this.pane(name), baseline)` with up to `submitMaxRetries` retries. Before each retry attempt (and before starting `watchCompaction`), check `session.compacting`: if a hook already cleared `session.compacting` or set `session.compacting.cancelling`, stop retrying immediately without pasting `/compact` again (returning HTTP 200 `{ ok: true }` so the already-emitted or pending `compact-ended` event governs release).
    - **Acceptance vs failed-paste cleanup (matching `runSubmit` at `machine/service.js:1435`):**
      - If the verdict is `'accepted'` **or** `'inconclusive'`: treat as accepted, keep `session.compacting` active, start `this.watchCompaction(name)` (without setting `session.turn_active = true` or advancing `turnEndSeq`), and return HTTP 200 `{ ok: true }`. (An inconclusive paste is guarded by `watchCompaction`'s timeout/cancel path rather than releasing the hold while the CLI might be compacting.)
      - Only when retries finish with `'pending-enter'` or `'dropped'` (or paste threw before Enter): clear `session.compacting = null`, persist sessions, send `Escape` then `C-u` to clear any leftover `/compact` in the composer (never storing `/compact` in `pendingPastes`), and return HTTP 503 `'session did not accept compaction command'`.
  - **Compaction watcher (`watchCompaction(name)`):**
    - Polls `adapter.compactState(session, this.pane(name), { transcriptSize: session.compacting.baseline_size })` every `this.compactPollMs ?? 500` ms.
    - **Single invariant:** `session.compacting` NEVER clears while the pane is still busy. It clears only when (a) `state === 'done'` (which already requires `compactReady`), (b) after cancellation (`cancelling: true`), `adapter.compactReady(session, pane)` becomes `true`, or (c) the session stops/dies.
    - When `state === 'done'` (and `!session.compacting.cancelling`): clears `session.compacting = null`, refreshes `session.context_tokens = adapter.contextTokens(session)`, persists sessions, and emits spooled `compact-ended` (`ok: true`).
    - When `Date.now() - session.compacting.started_at >= (this.compactTimeoutMs ?? 90_000)` or `state === 'failed'` (or `session.compacting.cancelling` was set by a hook error):
      - If `!session.compacting.cancelling`, marks `session.compacting.cancelling = true`, sets `session.compacting.error ||= (state === 'failed' ? 'compaction failed' : 'compaction timed out')`, persists sessions, and sends `Escape` then `C-u` once if `!adapter.compactReady(session, pane)` (cancelling compaction and clearing any `/compact` text restored into the composer).
      - Keeps polling `adapter.compactReady(session, this.pane(name))` until it returns `true` (or the session stops/dies); once idle (or dead), clears `session.compacting = null`, refreshes `session.context_tokens = adapter.contextTokens(session)`, persists sessions, and emits spooled `compact-ended` (`ok: false, error: ...`).
  - **Restart recovery (`reconcile()` / startup in `machine/service.js`):**
    - On machine startup, drain spooled offline hooks **before** resuming `watchCompaction(name)` for surviving ready sessions with persisted `session.compacting`, so any offline compaction failure hook replays against `session.compacting` first. Then, for any surviving ready session that still has `session.compacting`, immediately resume `this.watchCompaction(name)` if the tmux pane is alive; otherwise clear `session.compacting = null`, persist sessions, and emit `compact-ended` (`ok: false, error: 'session ended during compaction'`).
  - **Isolation guards during `session.compacting` (`machine/service.js`):**
    - `runSubmit()`: refuse normal submits with HTTP 409 `'session is compacting'`.
    - `raw(name, keys)` (`/keys` terminal typing): refuse with HTTP 409 `'session is compacting'` while `!session.compacting.cancelling`; once `session.compacting.cancelling` is `true`, allow `raw()` through so the user can manually unstick a pane from the terminal if `Escape` + `C-u` did not clear it.
    - `idleTurnState` poller: skip polling while `session.compacting` is set.
    - `hook(session, event, { spooled })`: while `current.compacting` is set:
      - Ignore `turn-ended` and `prompt` (`return { ignored: true }`; `watchCompaction` already detects prompts via `compactState === 'failed'`, cancels with `Escape` + `C-u`, and waits for `compactReady` before releasing).
      - On `turn-failed` or `limit-hit`:
        - Check whether the pane is still alive and not `compactReady`: if alive and `!adapter.compactReady(current, this.pane(session))` (whether `spooled` or live), do **not** clear `current.compacting` — mark `current.compacting.cancelling = true`, `current.compacting.error = event.error || 'compaction failed'`, persist sessions, send `Escape` + `C-u`, ensure `watchCompaction(session)` is running, and return `{ ignored: true }`.
        - If the pane is dead/stopped OR already `compactReady(current, this.pane(session))`: stop any watcher, clear `current.compacting = null`, refresh `current.context_tokens = adapter.contextTokens(current)`, persist sessions, build `forwarded = { type: 'compact-ended', session, thread_id: current.thread_id, ok: false, error: event.error || 'compaction failed', context_tokens: current.context_tokens, prepared: true }`, and follow the replay-safe return at `machine/service.js:1810` (`if (spooled) return { ok: true, event: forwarded }; await this.emitEvent(forwarded); return { ok: true };`).
- **Hide bare `/compact` from thread chat (`connectors/agy/hub.js`):**
  - In `parseAgy`, omit any turn whose trimmed `<USER_REQUEST>` text is exactly `'/compact'` and whose `replies` array is empty, so silent compaction never renders as a user bubble in thread chat.
- **Tests:** Extend `machine/test/session-compaction.test.js` with `contextTokens`, `compactReady`, `compactAccepted`, `compactState`, `/compact` idle gate, failed-paste cleanup, inconclusive acceptance, timeout/error `Escape`+`C-u` cancellation, `cancelling` `raw()` escape hatch, machine-restart recovery, and `spooled: true` hook replay; add a chat-filter test in `viewer/test/app-chat.test.js`.
- **Targeted validation:**
  - `node --test machine/test/agy-submit-recovery.test.js machine/test/session-compaction.test.js`
  - `node --test viewer/test/app-chat.test.js`

### 5. Hub-side runtime compaction orchestration and safety guards

**Files:** `viewer/app/sessions.js`, `viewer/app/routes.js`, `viewer/app/quiet.js`, `viewer/pages/term-view.js`, `viewer/test/app-compaction.test.js` *(new)*, `viewer/test/app-quiet.test.js`, `viewer/test/app-views.spec.js`

- **Why hub-orchestrated on `turn-ended`:** Keeps runtime compaction tied to live hub Settings (changes apply immediately on the next idle turn without restarting running sessions) and lets finished reviewer/verifier reports deliver immediately via `deliverReport()` before deciding whether a continuing session needs compaction.
- **Hold and expiry (`viewer/app/sessions.js`):**
  - Add `isCompacting(target)`: returns `true` while `target.compacting` is set and `(Date.now() - Date.parse(target.compacting_since || 0)) < COMPACT_HOLD_TIMEOUT_MS` (default `300_000` ms, configurable for tests). If expired, clear `target.compacting = false` and `delete target.compacting_since`.
  - Include `isCompacting(target)` in `held(target)` (`viewer/app/sessions.js:559`).
  - **Silent re-arm on 409 `'session is compacting'` in `deliver()` (`viewer/app/sessions.js:584-589`):** if `/submit` fails with a 409 whose message includes `'session is compacting'` (e.g. after hub hold expiry or a dropped `/compact` response), re-arm `target.compacting = true`, `target.compacting_since = new Date().toISOString()`, do **not** set `target.delivery_error`, save thread, and return `false` — keeping `held(target)` active (blocking `sendNow` and `quiet` nudges too) until `compact-ended` arrives.
  - `sendNow` (`viewer/app/sessions.js:613-626`) preserves its existing HTTP 409 refusal while `held(target)` (including `isCompacting(target)`) is true; messages stay queued in order and deliver as soon as `compact-ended` arrives.
  - In `viewer/app/routes.js` (`/keys` route): add no hub-side compaction block (so the machine's `raw()` 409 passes straight through during active compaction while allowing `cancelling` terminal recovery), and at `viewer/app/routes.js:1058-1062` skip setting `target.turn_ended = false` when `isCompacting(target)` is true (so pressing Enter/C-m to dismiss a screen during cancellation does not wedge delivery after `compact-ended`).
  - In `viewer/pages/term-view.js`, inside `sendKey()`'s `catch (failure)` block (covering **both** non-ok HTTP responses like 409 and rejected `fetch()` network errors), increment `generation` when `queuedGeneration === generation` so any remaining characters queued from the same paste/burst are aborted cleanly instead of letting a trailing suffix and Enter submit after compaction finishes.
- **Triggering compaction asynchronously after `turn-ended` (`viewer/app/sessions.js`):**
  - Store `target.context_tokens = Number.isInteger(payload.context_tokens) ? payload.context_tokens : null`.
  - After normal `turn-ended` handling (`deliverReport`, `quiet.arm`, `delivered_ids`), check whether `target` should auto-compact:
    1. `target.live && target.ready && target.turn_ended && !held(target) && !target.finished`
    2. `connectors.byProvider(target.provider)?.capabilities.runtimeCompact === true`
    3. `settings = await settingsStore.load(hub)`; `limit = settings.compaction_limits?.[target.provider] ?? null` is a positive integer.
    4. `Number.isInteger(target.context_tokens) && target.context_tokens >= limit`
    5. Loop guard: `target.last_compacted_turn_at !== target.turn_ended_at`
  - If all hold:
    - Set `target.compacting = true`, `target.compacting_since = new Date().toISOString()`, save `thread` (`await hub.save(thread)`), skip `deliver()` for `target`, and **return `200 { ok: true }` to the Stop hook first** so the CLI's Stop hook exits and returns the pane to idle!
    - Dispatch `setImmediate(() => requestCompact(hub, thread.id, target.name, target.turn_ended_at).catch(() => {}))` (matching `requestSwitch` at `viewer/app/sessions.js:771`).
    - Inside `requestCompact(hub, threadId, sessionName, turnEndedAt)`:
      - Run `hub.call(thread.machine, `/v1/sessions/${encodeURIComponent(sessionName)}/compact`, 'POST', {}, 15_000)` **outside** `hub.withThread` (so user messages, card presses, and events queue immediately without stalling on the up-to-15s `/compact` call).
      - Serialize only the follow-up thread state update via `hub.withThread(threadId, ...)`:
        - On success (or 409 `'session is compacting'`): record `target.last_compacted_turn_at = turnEndedAt` and save thread.
        - On failure (e.g. 409 `'session is not idle'`, 503, network error): clear `target.compacting = false`, `delete target.compacting_since` (without consuming `last_compacted_turn_at`), save thread, and call `deliver(hub, thread, target)` (if the machine actually started compaction before a network drop, `deliver()`'s `/submit` 409 handler re-arms `target.compacting` silently).
- **Handling `compact-ended` (`viewer/app/sessions.js`):**
  - Clear `target.compacting = false`, `delete target.compacting_since`, update `target.context_tokens = Number.isInteger(payload.context_tokens) ? payload.context_tokens : null`.
  - Do **not** call `quiet.arm()`, `deliverReport()`, or modify `owes_reply`, and do **not** re-trigger compaction.
  - Save `delivered_ids` + thread, then call `deliver(hub, thread, target)` so queued messages deliver immediately.
- **Quiet-turn guard (`viewer/app/quiet.js`):**
  - Return early at the top of `quiet.check()` while `isCompacting(target)` is true, suppressing both quiet-turn nudges and quiet escalation cards until `compact-ended` clears `compacting`.
- **Tests:** Create `viewer/test/app-compaction.test.js` covering async `setImmediate` trigger, queueing during compaction, `sendNow` 409 while held, 409 `'session is compacting'` silent re-arm in `deliver()`, loop guard, and `compact-ended` delivery; add a quiet-guard test in `viewer/test/app-quiet.test.js`; add a terminal paste-burst abort test (both 409 and rejected `fetch()`) in `viewer/test/app-views.spec.js`.
- **Targeted validation:**
  - `node --test viewer/test/app-compaction.test.js viewer/test/app-quiet.test.js`
  - `npm --prefix viewer run test:browser -- app-views.spec.js`

### 6. Non-goals & boundaries

- Do not modify `agy`'s binary or add unsupported keys to `~/.gemini/antigravity-cli/settings.json`.
- Do not modify role prompt files (`protocol/app/lead.md`, `protocol/app/sub-lead.md`, etc.) or shrink prompt sizes.
- Do not add a manual "Compact" button to the Agents screen or post chat cards when compaction runs.
- Do not change Kimi or Pi behavior.
- Do not change existing provider/model routing defaults.

### 7. Targeted validation summary

- `node connectors/export.js --check`
- `node --test machine/test/connectors-contract.test.js machine/test/name-guard.test.js machine/test/char-lib-argv.test.js machine/test/char-redaction.test.js machine/test/agy-submit-recovery.test.js machine/test/session-compaction.test.js`
- `node --test viewer/test/app-settings.test.js viewer/test/app-chat.test.js viewer/test/app-quiet.test.js viewer/test/app-compaction.test.js`
- `npm --prefix viewer run test:browser -- app-settings.spec.js app-views.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Hiding bare `/compact` turns with empty replies in `parseAgy` also hides a bare `/compact` typed manually in the terminal. | Anyone typing `/compact` directly in the terminal already sees the compaction output in the terminal and does not need a bare `/compact` user bubble in thread chat. | review-round-1 |
| Rare path: if compaction hangs past the 300s hub hold expiry (or a local `/compact` HTTP response drops on an empty-queue watched session), a quiet-turn nudge could fire before a `/submit` re-arms `isCompacting`. | Requires two unlikely events together (a >300s stuck compaction or dropped local loopback response AND a watched role ending a turn without a card/report on an empty queue), and worst outcome is a harmless quiet reminder (`realism.md`). | review-round-5 |
| Rare path: on machine restart while the hub is also unreachable and an older spooled event blocks the spool, a resumed compaction watcher could clear `compacting` before an offline compaction failure replays. | Requires four concurrent rare failures (machine restart mid-compaction + hub unreachable + older blocking spool entry + offline compaction failure hook) (`realism.md`). | review-round-6 |
| Rare path: a failure hook arriving during the exact final sub-second acceptance poll after Enter could race failed-paste cleanup. | Sub-second race window between two actors (`realism.md`). | review-round-6 |
| Rare path: typing a brand-new multi-character conversation message and pressing Enter in the raw terminal while compaction is in its >90s `cancelling` recovery state could trigger a turn whose Stop hook is ignored while `compacting` is still set. | Requires compaction to hang >90s, `Escape` + `C-u` to fail to clear it, AND the user to submit a full new prompt via raw terminal instead of dismissing the screen (`realism.md`). | review-round-6 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Verify that the first real turn after an Antigravity compaction resumes below the 200k token zone and continues following the session's role instructions. | review-round-1 |

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent (claude) | minor | Gemini `compaction_limit` sent at launch yet unused; document hub vs machine split | upheld | Spec §3 sends `compaction_limit` only for `mode === 'launch'`; Spec §5 explains why `runtime` compaction is hub-orchestrated |
| intent (claude) | minor | Claude `--autocompact` sets a window size, not exact trigger threshold | upheld | Spec §1 Claude manifest note clarifies window size behavior |
| intent (claude) | minor | Contrast live vs launch-time Settings updates in UI | upheld | Spec §1–§2 add section note and per-tool notes contrasting next-idle-turn vs new-session behavior |
| mechanics (gpt) | blocking | Machine could paste `/compact` before agy is idle and mistake busy pane for acceptance | upheld | Spec §4 adds `compactReady` idle gate (up to 5s poll) before paste and forbids accepting on `baseline.wasBusy` |
| mechanics (gpt) | blocking | Timeout could release queued messages while agy still compacting; leftover `/compact` in composer on failed submit | upheld | Spec §4 sends `Escape` + waits for idle on timeout, and sends `Escape` + `C-u` to clear composer on failed paste |
| mechanics (gpt) | major | Machine restart during compaction could leave `session.compacting` stuck | upheld | Spec §4 resumes `watchCompaction` on machine startup/reconcile for surviving panes (or emits `compact-ended` if pane died) |
| mechanics (gpt) | major | Terminal `/keys` (`raw()`) bypasses compaction hold | upheld | Spec §4–§5 reject `/keys` / `raw()` with 409 while `compacting` is set |
| mechanics (gpt) | major | Stop errors or permission prompts during compaction could surface as failed turn / needs card | upheld | Spec §4 intercepts `turn-failed`, `limit-hit`, `prompt`, and unexpected `turn-ended` in `hook()` while `current.compacting` is set, converting failures to `compact-ended` (`ok: false`) |
| mechanics (gpt) | major | Settings Save resending all three values overwrites concurrent edits in another tab; missing `blockDirty` / `resetCleanDraft` / `loadLatest` wiring | upheld | Spec §2 tracks `compactionDraft`/`compactionBaseline`, wires `blockDirty`/`resetCleanDraft`/`loadLatest`, and sends only changed keys on Save |
| mechanics (gpt) | major | Hardcoded provider checks violate `name-guard.test.js` and connector dispatch rules | upheld | Spec §1 adds `capabilities.runtimeCompact` and `settings.compaction` on manifests (D9), removes all hardcoded provider names outside `connectors/`, and adds `name-guard.test.js` to validation |
| mechanics (gpt) | minor | Playwright targeted command must use `npm --prefix viewer run test:browser -- app-settings.spec.js` | upheld | Updated Spec §2 and §7 validation commands |
| mechanics (gpt) | minor | Specify `sendNow` behavior while compacting | upheld | Spec §5 explicitly preserves `sendNow`'s 409 refusal while held/compacting |
| mechanics (gpt) | minor | `parseAgy` filter also hides manual bare `/compact` typed in terminal | accepted-risk | Recorded in Accepted Risks |
| mechanics (gpt) | minor | Check once built: verify first real turn after compaction resumes below 200k and follows role instructions | check-once-built | Recorded in Check Once Built |

### Round 2 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Added `capabilities.runtimeCompact` and `settings.compaction` metadata on connector manifests (`connectors/contract.js`, `connectors/README.md`, `connectors/*/manifest.js`); removed hardcoded provider checks outside `connectors/` and added `machine/test/name-guard.test.js` to validation (Spec §1, D9).
- Updated Settings UI spec for `compactionDraft`/`compactionBaseline`, `blockDirty`/`resetCleanDraft`/`loadLatest`, diff-only `PUT /settings/preferences` saves, Claude window-size wording, and live-vs-launch contrast note (Spec §2).
- Scoped `startBody.compaction_limit` strictly to `mode === 'launch'` connectors (Spec §3).
- Added `compactReady` idle gate before paste, failed-paste composer cleanup (`Escape` + `C-u`), timeout cancel-and-wait (`Escape`), machine-restart `watchCompaction` recovery, `/keys` (`raw()`) 409 guard, and `hook()` isolation for `turn-failed`/`limit-hit`/`prompt`/`turn-ended` during compaction (Spec §4).
- Clarified `sendNow` 409 preservation during compaction and hub-orchestration rationale (Spec §5).
- Updated targeted Playwright validation command to `npm --prefix viewer run test:browser -- app-settings.spec.js` (Spec §2, §7).
- Recorded Accepted Risk (manual bare `/compact` hidden in chat) and Check Once Built #1.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent (claude) | minor | `describe()` has no `tools` key and Settings UI has no `data.tools` | upheld | Spec §1–§2 read connector compaction metadata from `window.WHEELCHAIR_TOOLS` (`/wheelchair/assets/tools.js`); `describe()` adds only `compaction_limits` |
| mechanics (gpt) | blocking | Manifest changes leave `connectors/registry.json` stale and break contract test | upheld | Spec §1 and §7 include regenerating `connectors/registry.json` with `node connectors/export.js` and validating `node connectors/export.js --check` |
| mechanics (gpt) | blocking | Timeout releases queued messages even if pane stays busy after Escape; unreadable transcript releases early | upheld | Spec §4 treats unreadable transcript as `'running'`, and on timeout/`'failed'` if still busy after `Escape` + wait, sets `session.turn_active = true` and emits `compact-ended` with `still_busy: true` (Spec §5 sets `target.turn_ended = false` so queued messages wait for real idle) |
| mechanics (gpt) | major | Recording `session.compacting` only after acceptance leaves a post-Enter window for hooks/restarts | upheld | Spec §4 records and persists `session.compacting` before pasting `/compact`, clearing it if submission fails |
| mechanics (gpt) | major | Calling `await emitEvent()` inside `hook()` when `spooled: true` deadlocks replay drain | upheld | Spec §4 uses `machine/service.js:1810` pattern (`if (spooled) return { ok: true, event: forwarded }`) |
| mechanics (gpt) | major | `term-view.js` sends paste char-by-char, so 409 drops only the prefix and can submit the suffix + Enter when compaction ends | upheld | Spec §5 increments `generation` in `term-view.js` `sendKey()` on non-ok response to abort the rest of the queued burst |
| mechanics (gpt) | minor | Settings draft wiring misses `enterBlocks()` | upheld | Spec §2 wires `'compaction'` into `enterBlocks()` alongside `blockDirty`, `resetCleanDraft`, and `loadLatest` |
| mechanics (gpt) | minor | `runtimeCompact` contract omits `submitBaseline` and an adapter acceptance check | upheld | Spec §1 and §4 add `compactAccepted` to `CAPABILITIES.runtimeCompact` and require `submitBaseline` in `validate()` |
| mechanics (gpt) | minor | `deliverReport()` handles reviewers and verifiers, not mappers | upheld | Fixed wording in Spec §5 |

### Round 3 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Added `connectors/registry.json` regeneration (`node connectors/export.js` and `--check`), added `compactAccepted` to `CAPABILITIES.runtimeCompact`, and required `submitBaseline` in `connectors/contract.js` `validate()` (Spec §1, §4, §7).
- Switched Settings UI tool metadata source from nonexistent `data.tools` to `window.WHEELCHAIR_TOOLS` (`/wheelchair/assets/tools.js`) and added `'compaction'` to `enterBlocks()` (Spec §1, §2).
- Persisted `session.compacting` before pasting `/compact` (clearing on submit failure), treated transient unreadable transcript as `'running'`, added `still_busy: true` handoff (`session.turn_active = true` / `target.turn_ended = false`) when the pane stays busy after timeout/`'failed'` `Escape`, and used the replay-safe `if (spooled) return { ok: true, event: forwarded }` path in `hook()` (Spec §4, §5).
- Updated `viewer/pages/term-view.js` `sendKey()` to bump `generation` on non-ok responses so a paste burst aborts cleanly on 409 (Spec §5).
- Corrected `deliverReport()` wording in Spec §5 to name reviewers and verifiers only.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent (claude) | major | `still_busy` handoff leaves `target.turn_ended = false` forever because `/compact` emits no `PLANNER_RESPONSE` for `idleTurnState` | upheld | Removed `still_busy` completely; Spec §4 keeps `session.compacting` active while `watchCompaction` polls `compactReady` after `Escape`, emitting `compact-ended` only once idle or dead |
| mechanics (gpt) | blocking | Same `still_busy` handoff wedges queued messages indefinitely | upheld | Removed `still_busy` completely; Spec §4 keeps `session.compacting` active until `compactReady` is true |
| mechanics (gpt) | blocking | `submitBaseline` requirement breaks existing `connectors-contract.test.js:95-106` idle-state test | upheld | Added `machine/test/connectors-contract.test.js` to Spec §1 with explicit update to the idle-state fixture (`runtimeCompact: false`) plus a new `runtimeCompact` contract test |
| mechanics (gpt) | major | `hook()` failure path (`prompt`/`turn-failed`/`limit-hit`) cleared `compacting` before pane was idle | upheld | Spec §4 ignores `prompt` in `hook()` (handled by `watchCompaction`) and on live `turn-failed`/`limit-hit` sets `cancelling: true` + `Escape` so `watchCompaction` waits for `compactReady` before clearing `compacting` |
| mechanics (gpt) | major | `still_busy` left Send now and `/keys` open while pane was still busy | upheld | Resolved by keeping `session.compacting` active until `compactReady` is true |
| mechanics (gpt) | major | Dropped `/compact` HTTP response could race retry against cleared `compacting` under `still_busy` | upheld | Resolved by keeping `session.compacting` active until `compactReady` is true (machine `runSubmit()` returns 409 `'session is compacting'`) |
| mechanics (gpt) | major | `term-view.js` rejected `fetch()` goes to `catch` without bumping `generation` | upheld | Spec §5 bumps `generation` inside `catch (failure)` in `sendKey()`, covering both non-ok HTTP responses and network drops |
| mechanics (gpt) | minor | Settings defaults example wrote `codex` instead of manifest provider key `gpt` | upheld | Fixed Spec §2 example to `{ gemini: 160000, claude: null, gpt: null }` |

### Round 4 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Removed `still_busy` completely; `session.compacting` stays active on the machine across timeouts, `'failed'` states, and live `hook()` failures (`cancelling: true` + `Escape`), with `watchCompaction` polling `compactReady` until idle or dead (Spec §4, §5, D10).
- Added `machine/test/connectors-contract.test.js` to Spec §1.
- Moved `term-view.js` `generation` bump into `sendKey()`'s `catch (failure)` block (Spec §5).
- Fixed Codex provider key in Spec §2 example from `codex` to `gpt`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent (claude) | major | Cancellation sends only `Escape` and blocks `raw()` forever if `Escape` leaves `/compact` in composer or non-idle screen | upheld | Spec §4 sends `Escape` + `C-u` on cancel and allows `raw()` through once `session.compacting.cancelling` is `true` (Spec §5 delegates `/keys` compaction check to machine `raw()`) |
| intent (claude) | minor | Hub 120s hold expiry causes `deliver()` to record `delivery_error` on 409 `'session is compacting'` | upheld | Spec §5 raises `COMPACT_HOLD_TIMEOUT_MS` to 300s and re-arms `target.compacting` silently on `/submit` 409 `'session is compacting'` without setting `delivery_error` |
| mechanics (gpt) | blocking | Replayed failure (`spooled: true`) in `hook()` cleared `current.compacting` without checking pane idle | upheld | Spec §4 checks live pane `compactReady` even on `spooled: true` replay; only clears `compacting` and emits `compact-ended` if pane is dead or already idle |
| mechanics (gpt) | blocking | Failed-paste cleanup released hold on `'inconclusive'` acceptance after Enter | upheld | Spec §4 treats `'accepted'` or `'inconclusive'` as accepted (matching `runSubmit`), running failed-paste cleanup only on `'pending-enter'` or `'dropped'` |
| mechanics (gpt) | blocking | Setting `runtimeCompact: false` alone in `connectors-contract.test.js:95-106` fails because cloned `agy` module retains the 5 capability methods | upheld | Spec §1 explicitly deletes all 5 `runtimeCompact` methods alongside setting `runtimeCompact: false` in the idle-state fixture |
| mechanics (gpt) | blocking | Validation commands named new test files (`session-compaction.test.js`, `app-compaction.test.js`) without listing them in Spec Files | upheld | Added both new test files (and existing test files) to Spec §2–§5 Files and described their test coverage |
| mechanics (gpt) | major | Hub awaiting `/compact` inside `turn-ended` handler blocks Stop hook from exiting so idle gate times out | upheld | Spec §5 sets `target.compacting = true`, returns `200 { ok: true }` to the Stop hook first, and dispatches `POST /v1/sessions/:name/compact` asynchronously via `setImmediate` (and consumes `last_compacted_turn_at` only on success/409-compacting) |
| mechanics (gpt) | major | Hub hold expiry or lost `/compact` response could reopen `sendNow` and `quiet` while machine is still cancelling | upheld | Spec §5 raises hold timeout to 300s and silently re-arms `target.compacting` on `/submit` 409 `'session is compacting'`, keeping `held(target)` / `sendNow` / `quiet` protected |
| mechanics (gpt) | minor | Targeted browser checks omitted `app-views.spec.js` for `term-view.js` paste-burst abort | upheld | Added `viewer/test/app-views.spec.js` to Spec §5 Files and `npm --prefix viewer run test:browser -- app-views.spec.js` to Spec §5 and §7 |

### Round 5 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:**
- Dispatched `POST /v1/sessions/:name/compact` asynchronously via `setImmediate` after saving `target.compacting = true` and returning `200 { ok: true }` to the Stop hook, recording `last_compacted_turn_at` only on success / 409-compacting (Spec §5).
- Raised hub `COMPACT_HOLD_TIMEOUT_MS` to 300s and made `deliver()` silently re-arm `target.compacting` on `/submit` 409 `'session is compacting'` without recording `delivery_error` (Spec §5).
- Sent `Escape` + `C-u` on cancellation and allowed `raw()` (`/keys`) through once `session.compacting.cancelling` is `true` (delegating `/keys` compaction guard to `machine/service.js:raw()`) (Spec §4, §5).
- Treated `'inconclusive'` acceptance from `compactAccepted` as accepted (matching `runSubmit`), running failed-paste cleanup only on `'pending-enter'` / `'dropped'` (Spec §4).
- Checked pane liveness / `compactReady` in `hook()` even during `spooled: true` replay before clearing `current.compacting` (Spec §4).
- Updated Spec §1 `connectors-contract.test.js` fixture instructions to delete all five `runtimeCompact` methods when setting `runtimeCompact: false`.
- Listed all new and edited test files (`machine/test/session-compaction.test.js`, `viewer/test/app-compaction.test.js`, `viewer/test/app-views.spec.js`, etc.) in Spec §2–§5 Files and added `app-views.spec.js` to targeted browser validation (Spec §5, §7).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent (claude) | minor | `/keys` bullet in Spec §5 had half-finished drafting wording | upheld | Cleaned up Spec §5 `/keys` bullet to state plainly that the hub adds no compaction block and passes `raw()` 409 through |
| intent (claude) | minor | `requestCompact` named `hub.queue(threadId)` instead of `hub.withThread` | upheld | Fixed Spec §5 to name `hub.withThread(threadId, ...)` wrapping both `hub.call` and state update |
| intent (claude) | minor | Rare path: quiet-turn guard relies on `isCompacting` (300s expiry) | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks |
| mechanics (gpt) | blocking | Failure hook can clear `session.compacting` while `/compact` acceptance loop is still retrying | upheld | Spec §4 checks `session.compacting` (and `!cancelling`) before each retry and before `watchCompaction`, stopping retries immediately if a hook already handled it |
| mechanics (gpt) | major | Pressing Enter/C-m during cancellation sets `target.turn_ended = false` in `routes.js:1058-1062`, wedging delivery after `compact-ended` | upheld | Spec §5 skips setting `target.turn_ended = false` at `viewer/app/routes.js:1058-1062` while `isCompacting(target)` is true |
| mechanics (gpt) | major | Lost `/compact` response or >300s expired hub hold can expose empty-queue watched session to quiet escalation | accepted-risk | Rare path per `realism.md` (requires >300s hang or dropped local loopback response AND empty-queue watched role ending without card/report); recorded in Accepted Risks |
| mechanics (gpt) | major | Restart recovery leaves `watchCompaction` and offline spool replay unordered | upheld | Spec §4 drains spooled offline hooks before resuming `watchCompaction` for surviving compacting sessions on startup |
| mechanics (gpt) | major | Terminal draft causes idle gate 409, then hub falls back to normal `deliver()` into same composer | declined | Falling back to `deliver()` when `/compact` declines with 409 `'session is not idle'` is identical to existing `turn-ended` → `deliver()` behavior (`viewer/app/sessions.js:773`) when compaction is off; compaction introduces no new hazard |
| mechanics (gpt) | minor | `compactState()` needs explicit `extracted !== null` check before `extracted.box` | upheld | Added `extracted !== null &&` in Spec §4 `compactState()` |
| mechanics (gpt) | minor | §5 named `hub.queue(threadId)` instead of `hub.withThread` | upheld | Fixed Spec §5 to name `hub.withThread(threadId, ...)` |

### Round 6 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:**
- Added `session.compacting` / `!cancelling` guard before each retry in the `/compact` acceptance loop so a failure hook cannot race a retry paste (Spec §4).
- Ordered machine startup recovery to drain spooled offline hooks before resuming `watchCompaction` for surviving compacting sessions (Spec §4).
- Added explicit `extracted !== null &&` check before `extracted.box` in `compactState()` (Spec §4).
- Skipped setting `target.turn_ended = false` in `viewer/app/routes.js:1058-1062` (`/keys`) while `isCompacting(target)` is true, cleaned up the `/keys` wording, and replaced `hub.queue(threadId)` with `hub.withThread(threadId, ...)` (Spec §5).
- Recorded rare-path Accepted Risk for >300s / dropped-response quiet escalation on empty-queue watched sessions.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent (claude) | minor | Wrapping the 15s `/compact` `hub.call` inside `hub.withThread` stalls chat sends during compaction | upheld | Spec §5 runs `hub.call` outside `hub.withThread` and uses `hub.withThread` only for the thread state update |
| mechanics (gpt) | major | Startup spool drain blocked by older event while hub unreachable could let watcher clear `compacting` before offline failure replays | accepted-risk | Rare path per `realism.md` (requires 4 concurrent failures); recorded in Accepted Risks |
| mechanics (gpt) | blocking | Rare path: failure hook arriving during final sub-second acceptance poll could race failed-paste cleanup | accepted-risk | Rare path per `realism.md` (sub-second race); recorded in Accepted Risks |
| mechanics (gpt) | major | Typing a real conversation message in raw terminal during >90s `cancelling` state could have its Stop hook swallowed | accepted-risk | Rare path per `realism.md` (requires >90s hang + failed Escape+C-u + full prompt typed in raw terminal); recorded in Accepted Risks |
| mechanics (gpt) | minor | Quiet guard should return early at top of `quiet.check()` to cover escalation branches too, not just nudges | upheld | Updated Spec §5 to guard at the top of `quiet.check()` |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|
| T1 | Connector contract, manifests, registry, and agy/claude/codex adapter compaction support (Spec §1, §3 connectors, §4 connectors) | `connectors/contract.js`, `connectors/README.md`, `connectors/*/manifest.js`, `connectors/registry.json`, `connectors/claude/machine.js`, `connectors/codex/machine.js`, `connectors/agy/machine.js`, `connectors/agy/hub.js`, `machine/test/connectors-contract.test.js`, `viewer/test/app-chat.test.js` | standard (gpt / gpt-6.1-terra) | wc-d1205f545b2a-worker | `node connectors/export.js --check`; `node --test machine/test/connectors-contract.test.js machine/test/name-guard.test.js machine/test/char-lib-argv.test.js machine/test/char-redaction.test.js machine/test/agy-submit-recovery.test.js`; `node --test viewer/test/app-chat.test.js` | done |
| T2 | Settings model, preferences API, and Settings UI compaction controls (Spec §2) | `viewer/app/settings.js`, `viewer/app/routes.js` (`PUT /settings/preferences`), `viewer/pages/settings.js`, `viewer/test/app-settings.test.js`, `viewer/test/app-settings.spec.js` | standard (claude / claude-sonnet-5-5) | wc-d1205f545b2a-worker-2 | `node --test viewer/test/app-settings.test.js machine/test/name-guard.test.js`; `npm --prefix viewer run test:browser -- app-settings.spec.js` | done |
| T3 | Machine-side compaction lifecycle, launch limit validation/persistence, isolation guards, and tests (tricky) (Spec §3 machine, §4 machine) | `machine/service.js`, `machine/API.md`, `machine/test/session-compaction.test.js` | standard (gpt / gpt-6.1-terra) | wc-d1205f545b2a-worker-3 | `node --test machine/test/char-lib-argv.test.js machine/test/char-redaction.test.js machine/test/agy-submit-recovery.test.js machine/test/session-compaction.test.js machine/test/name-guard.test.js` | done |
| T4 | Hub-side launch payload, runtime compaction orchestration, quiet guard, and terminal paste-burst abort (tricky) (Spec §3 hub, §5) | `viewer/app/sessions.js`, `viewer/app/routes.js` (`/keys`), `viewer/app/quiet.js`, `viewer/pages/term-view.js`, `viewer/test/app-compaction.test.js`, `viewer/test/app-quiet.test.js`, `viewer/test/app-views.spec.js` | standard (gpt / gpt-6.1-terra) | wc-d1205f545b2a-worker-4 | `node --test viewer/test/app-compaction.test.js viewer/test/app-quiet.test.js machine/test/name-guard.test.js`; `npm --prefix viewer run test:browser -- app-views.spec.js` | done |

## Log

- 2026-11-30: Created `PLAN.md` after `IDEA.md` confirmed (`4ed16e2a`). Messaged `wc-e2552a8c5239-lead` (`Auto-update setting`) to check Settings overlap.
- 2026-11-30: Settled W1 via isolated live `agy` probes: bare `/compact` writes `USER_INPUT` + `CHECKPOINT` (`status: "DONE"`), does not fire `Stop`, and returns to `? for shortcuts` with no extra reply turn; `/compact <text>` triggers an unwanted reply turn. Settled W2 via `claude --help` (`--autocompact <auto|tokens>`, min 100k) and `codex --help` (`-c model_auto_compact_token_limit=<tokens>`).
- 2026-11-30: Pre-review overlap check (`wc.js session leads`) confirmed no new overlapping threads beyond `e2552a8c5239` (settled in D5). Set `status: ready-for-review` and started Round 1 review.
- 2026-11-30: Triaged Round 1 (13 counted findings: 2 blocking, 5 major, 5 minor upheld + 1 minor accepted-risk; plus 1 check-once-built). Updated Spec and started Round 2 review.
- 2026-11-30: Triaged Round 2 (9 counted findings: 2 blocking, 3 major, 4 minor upheld). Updated Spec and started Round 3 review.
- 2026-11-30: Triaged Round 3 (8 counted findings: 2 blocking, 5 major, 1 minor upheld). Removed `still_busy` handoff, paused at 3-round review budget; Collin confirmed keeping hold-until-idle design (D10), resetting budget.
- 2026-11-30: Triaged Round 4 (9 counted findings: 4 blocking, 3 major, 2 minor upheld). Switched `/compact` dispatch to `setImmediate` after Stop-hook reply, added `Escape`+`C-u` + `cancelling` `/keys` escape hatch, silent 409 re-arm, inconclusive-as-accepted, spooled-replay pane check, and explicit test file ownership. Starting Round 5 review.
- 2026-11-30: Triaged Round 5 (6 counted findings upheld, 2 rare-path accepted-risk, 1 declined). Updated Spec and ran Round 6.
- 2026-11-30: Round 6 clean (0 blocking/major upheld; 2 minor upheld and fixed; 3 rare-path accepted-risk recorded). Added Spec Mermaid diagram, set `status: approved`, verified Ready check (`wc.js session list` OK, `codex/preflight.sh` fresh with 85h remaining), and posted approval card.
- 2026-11-30 — T1 accepted (band: scout): connector contract, manifests, registry, and agy/claude/codex compaction adapters merged.
- 2026-11-30 — Choice: T3, machine/service.js: prepare all unprepared offline hooks before recovery even without a hub connection, so a delivery backlog cannot reorder recovery.
- 2026-11-30 — Choice: T3, machine/service.js: treat verification errors after Enter as inconclusive and retain the hold because command acceptance is unknown.
- 2026-11-30 — T3 accepted (band: self): machine-side launch limit validation/persistence, runtime compaction endpoint/watcher/isolation/recovery, and tests merged (with 409 `'session is compacting'` message alignment in `compact()`).
- 2026-11-30 — Choice: T2, viewer/pages/settings.js: shorthand takes whole numbers only (`1.5m` refused); one Save button for the block (Enter also saves) and any invalid row blocks the whole save; save note says "Saved"; drafts parsing to the saved baseline send nothing; each row shows a "Blank: …" line; text typed while a save is in flight is kept; section note omits tool names and rows use `t.label`.
- 2026-11-30 — T2 accepted (band: bigger-scout): Settings model, preferences API, and Settings UI compaction controls merged (plus `viewer/app/API.md` updated for `compaction_limits`).
- 2026-11-30 — Choice: T4, viewer/app/sessions.js: when starting compaction, defer any other queued delivery targets to the existing retry mechanism so the Stop hook returns immediately.
- 2026-11-30 — T4 accepted (band: self): hub-side launch payload, runtime compaction orchestration, quiet guard, and terminal paste-burst abort merged. Moving to `status: verifying`.
- 2026-11-30 — Choice: R1-1, machine/service.js: guard all spool drain requests during initialization (`this.startingUp`) so compaction recovery cannot drain before the HTTP listener starts.
- 2026-11-30 — R1-1 accepted (band: scout): startup defers event spool delivery until HTTP server is listening; regression test added.
- 2026-11-30 — Choice: R1-2, viewer/test/app-compaction.test.js: used a direct route fixture to control pending machine responses without modifying shared test helpers.
- 2026-11-30 — R1-2 accepted (band: scout): `raw()` / `POST /v1/sessions/:name/keys` returns `{ ok: true, compacting }` and hub `/keys` skips `turn_ended = false` only when `sent?.compacting` is true; regression tests added. Starting Attempt 2 verification.
- 2026-11-30 — Choice: R2-1, machine/test/session-compaction.test.js: used a simulated serialized hub with a real machine HTTP handler to reproduce the lock cycle without starting a separate hub service.
- 2026-11-30 — R2-1 accepted (band: scout): `finishCompaction(..., { wait: false })` defers `emitEvent` via `setImmediate` in `stop()` / `stopFatal()`, `stopSession()` clears `compacting`, `machine/API.md` updated, and deadlock regression test added. Starting Attempt 3 verification.
- 2026-11-30 — R3-1 accepted (band: scout): updated `machine/test/accounts.test.js:123` to expect `{ context_tokens: 9430 }` from `onTurnEnded` (full-run failure from `72bb1467`). Starting Attempt 4 verification.

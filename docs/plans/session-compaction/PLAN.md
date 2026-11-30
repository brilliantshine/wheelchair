---
slug: session-compaction
status: ready-for-review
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

## Spec

### 1. Settings model, API, and UI

**Files:** `viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/pages/settings.js`

- **Schema & defaults (`viewer/app/settings.js`):**
  - Add `compaction_limits` to `defaults()`:
    ```js
    compaction_limits: { gemini: 160000, claude: null, codex: null }
    ```
  - Supported provider keys are strictly `['gemini', 'claude', 'codex']`.
  - Valid value for each key: `null` (tool default / no wheelchair override) or an integer in `[100000, 1000000]` (inclusive). Rationale: Claude Code's `--autocompact` requires at least `100000`, and Antigravity lead startup already uses ~50k–60k tokens.
  - `normalize(saved)` fills missing keys from defaults (`gemini: 160000`, `claude: null`, `codex: null`), preserves valid `null` or integer values in `[100000, 1000000]`, and falls back invalid persisted values to their per-key default.
  - `describe(hub)` includes `compaction_limits` in the returned settings snapshot.
- **Preferences route (`viewer/app/routes.js`):**
  - In `PUT /settings/preferences`, accept optional `body.compaction_limits`:
    - Must be a plain object whose keys are a subset of `['gemini', 'claude', 'codex']` (reject unknown keys or non-object with HTTP 400 and a plain-language message).
    - Each provided key's value must be `null` or an integer in `[100000, 1000000]` (reject non-integers, NaN, strings, booleans, or out-of-range values with HTTP 400 naming the 100k–1M range).
    - Merge validated keys into `value.compaction_limits` (so updating one tool preserves the other two) and return `compaction_limits: value.compaction_limits` in the 200 response.
- **Settings UI (`viewer/pages/settings.js`):**
  - Add a `'compaction'` block to the `'usage'` category (`"Usage and balancing": ['usage', 'balancing', 'compaction']`) and include `compaction_limits` in `blockSlice('compaction', d)` so live-refresh polling updates it cleanly and respects unsaved drafts.
  - Render a **Session compaction** section with one input row per tool:
    - **Antigravity Gemini** (placeholder `Tool default (~510k)`, default value `160k`, helper note: compacts between turns when idle to stay under the 200k long-context zone).
    - **Claude** (placeholder `Tool default`, helper note: passed to new Claude sessions via `--autocompact`).
    - **Codex** (placeholder `Tool default (~245k)`, helper note: passed to new Codex sessions via `model_auto_compact_token_limit`).
  - Input parsing on Save:
    - Blank / whitespace-only clears the limit (`null`).
    - Accepts plain integers (e.g. `160000`) or `k`/`K` shorthand (e.g. `160k` -> `160000`, `200K` -> `200000`, `1m`/`1M` -> `1000000`); display saved values cleanly (e.g., `160k` when an exact multiple of 1,000, else the integer).
    - Show inline validation error if out of `100k–1M` or unparseable, and surface server 400 errors inline.
    - Save via `PUT /settings/preferences` with `{ compaction_limits: { gemini, claude, codex } }` using the existing `withLocalWrite` / `withMutationRequest` live-refresh pattern.
  - **Targeted validation:**
    - `node --test viewer/test/app-settings.test.js`
    - `npx --prefix viewer playwright test viewer/test/app-settings.spec.js`

### 2. Launch-time native compaction limits for Claude and Codex

**Files:** `viewer/app/sessions.js`, `machine/service.js`, `connectors/claude/machine.js`, `connectors/codex/machine.js`

- **Hub -> Machine start payload (`viewer/app/sessions.js`):**
  - In `startSession`, read `settings.compaction_limits` and include `compaction_limit: settings.compaction_limits?.[provider] ?? null` in `startBody` for every session (all roles per D6).
- **Machine start & switch persistence (`machine/service.js`):**
  - In `startOptions(input)`, validate `compaction_limit`: accept `undefined`/`null` (-> `null`) or an integer in `[100000, 1000000]`; reject invalid values with HTTP 400.
  - Persist `compaction_limit` on the `session` record in `startIn()` and preserve it across `runSwitch()` when switching accounts.
- **Claude connector (`connectors/claude/machine.js`):**
  - In `command(input, session, worktree, context)`, when `Number.isInteger(session.compaction_limit)` (in `[100000, 1000000]`), include `'--autocompact', String(session.compaction_limit)` in `argv`. When `null`/absent, omit `--autocompact` so Claude uses its default.
- **Codex connector (`connectors/codex/machine.js`):**
  - In `command(input, session, worktree, context)`, when `Number.isInteger(session.compaction_limit)` (in `[100000, 1000000]`), include `'-c', \`model_auto_compact_token_limit=${session.compaction_limit}\`` in `argv` **before** `projectStart` (so it is never redacted as an MCP secret and always precedes `resume <thread_id>`). When `null`/absent, omit it.
- **Other connectors (`kimi`, `pi`, `agy`):**
  - Ignore `session.compaction_limit` at launch (no CLI flag passed; `agy` uses runtime compaction in Sections 3–4).
- **Targeted validation:**
  - `node --test machine/test/char-lib-argv.test.js machine/test/char-redaction.test.js machine/test/session-compaction.test.js`

### 3. Connector contract & Antigravity Gemini token reading + compaction mechanics

**Files:** `connectors/contract.js`, `connectors/agy/machine.js`, `connectors/agy/hub.js`, `machine/service.js`, `machine/API.md`

- **Connector contract (`connectors/contract.js`):**
  - Add `'contextTokens'`, `'compactCommand'`, and `'compactState'` to `OPTIONAL.machine`.
  - In `validate()`, enforce that if any of `compactCommand` or `compactState` is present on a machine adapter, both `compactCommand` and `compactState` must be functions, and `contextTokens` (when present) must be a function.
- **Antigravity context token measurement (`connectors/agy/machine.js`):**
  - Implement `contextTokens(session)`:
    - Reads `session.source_transcript` (returning `null` if unbound or unreadable).
    - Scans JSONL lines in order (streaming in 64 KiB chunks like `idleTurnState`, not loading unbounded buffers unnecessarily).
    - Tracks the latest `PLANNER_RESPONSE` token total `(Number(row.input_tokens) || 0) + (Number(row.cache_read_tokens) || 0)` **only after the latest `CHECKPOINT` row**. If a `CHECKPOINT` row appears after the last `PLANNER_RESPONSE` (or no `PLANNER_RESPONSE` with positive tokens appears after the latest `CHECKPOINT`), return `null` (indicating freshly compacted / no post-checkpoint measurement yet).
    - Ignore malformed JSON lines safely.
  - In `onTurnEnded(session, event)`, when the turn is accepted (not `{ ignored: true }`), compute `const context_tokens = module.exports.contextTokens(session)` and return `{ ...(context_tokens != null ? { context_tokens } : {}) }`.
  - In `machine/service.js` (`hook()`), when `adapter.onTurnEnded` returns a positive integer `result.context_tokens`, attach `context_tokens: result.context_tokens` to the forwarded `turn-ended` event (and store `current.context_tokens = result.context_tokens` on the session).
- **Antigravity compaction command & completion check (`connectors/agy/machine.js`):**
  - `compactCommand()` returns `'/compact'` (bare `/compact`, per D8).
  - `compactState(session, pane, baseline)`:
    - Reads `session.source_transcript` bytes appended after `baseline.transcriptSize` (complete lines only, ignoring incomplete trailing line).
    - Checks whether a row with `row.type === 'CHECKPOINT' && row.status === 'DONE'` has appeared since `baseline.transcriptSize`.
    - Inspects `pane`: `isIdleFooter(pane, extracted)` and `!isWorkingPane(pane, extracted)` and `isEmptyOrPlaceholder(extracted.box)`.
    - Returns:
      - `'done'` when a `CHECKPOINT` (`status: 'DONE'`) appeared after `baseline.transcriptSize` AND the pane is back to idle (`isIdleFooter && !isWorkingPane && isEmptyOrPlaceholder`).
      - `'failed'` if an error row or onboarding/permission prompt is blocking or transcript shrank (`size < baseline.transcriptSize`).
      - `'running'` otherwise.
- **Machine compaction endpoint (`machine/service.js`, `machine/API.md`):**
  - Add `POST /v1/sessions/:name/compact` (authenticated like `/v1/sessions/:name/submit`, documented in `machine/API.md`).
  - Validates the session is managed, live, `status === 'ready'`, `!session.end_reason`, `!session.turn_active`, `!session.compacting`, and its adapter implements `compactCommand` + `compactState` (otherwise returns HTTP 409 with a clear reason).
  - Serializes through `this.submitQueues` (same per-session queue as `submit()`) so `/compact` can never interleave with tmux paste/Enter from `submit()`.
  - Inside the serialized step:
    - Re-checks `ready && !end_reason && !turn_active && !compacting`.
    - Captures `baseline = adapter.submitBaseline(session, this.pane(name))` (requires `baseline.bound && baseline.transcriptSize !== null`; else 409).
    - Submits `adapter.compactCommand()` (`'/compact'`) using the same tmux paste + Enter + `submitCheck` verification loop (retrying `pending-enter` / `dropped` up to `submitMaxRetries`), **without** setting `session.turn_active = true` and **without** advancing `turnEndSeq`.
    - Marks `session.compacting = { started_at: Date.now(), baseline_size: baseline.transcriptSize }`, persists sessions, starts a background poll loop (e.g. every 500ms, configurable via `this.compactPollMs`, with timeout `this.compactTimeoutMs ?? 90_000`), and returns HTTP 200 `{ ok: true }`.
  - Background compaction watcher on the machine:
    - Polls `adapter.compactState(session, this.pane(name), { transcriptSize: session.compacting.baseline_size })`.
    - On `'done'`, `'failed'`, timeout, or session death/stop:
      - Clears `session.compacting = null`, updates `session.context_tokens = adapter.contextTokens?.(session) ?? null`, persists sessions.
      - Emits a spooled event `{ type: 'compact-ended', session: name, thread_id: session.thread_id, ok: state === 'done', ...(error ? { error } : {}), context_tokens: session.context_tokens }` to the hub via `emitEvent()`.
  - Guard in `runSubmit()`: if `session.compacting` is truthy, refuse normal `submit()` with HTTP 409 `'session is compacting'` (hub's `held()` already prevents this in normal flow; this enforces the invariant at the machine boundary too).
  - Guard in `idleTurnState` polling loop (`machine/service.js`): skip `idleTurnState` checks while `session.compacting` is set so synthetic `turn-ended` never fires during compaction.
- **Hide bare `/compact` from thread chat (`connectors/agy/hub.js`):**
  - In `parseAgy`, when a `USER_INPUT` row's extracted `<USER_REQUEST>` trimmed body is exactly `'/compact'` (and any following rows before the next `USER_INPUT` contain no assistant text / tool calls), omit that synthetic turn from the rendered chat messages so silent auto-compaction never appears as a fake user bubble in the thread UI. (Note: `CHECKPOINT` rows are already ignored by line 9's type filter.)
- **Targeted validation:**
  - `node --test machine/test/connectors-contract.test.js machine/test/agy-submit-recovery.test.js machine/test/session-compaction.test.js`
  - `node --test viewer/test/app-chat.test.js`

### 4. Hub-side Antigravity compaction orchestration, queueing, and safety guards

**Files:** `viewer/app/sessions.js`, `viewer/app/hub.js`

- **Holding queued messages during compaction (`viewer/app/sessions.js`):**
  - Add a helper `isCompacting(target)`: returns `true` when `target.compacting` is set and `(Date.now() - Date.parse(target.compacting_since || 0)) < COMPACT_HOLD_TIMEOUT_MS` (default `120_000` ms, configurable for tests). If expired (e.g. machine crashed while compacting), treat as not held and clear `target.compacting` / `target.compacting_since` on next save/deliver so a session can never stay permanently wedged.
  - Include `isCompacting(target)` in `held(target)` (`viewer/app/sessions.js:559`). Because `canDeliver` checks `!held(target)` (even for `midTurn = true` / "Send now"), every user message, card press, and inter-agent message automatically queues safely until `compact-ended` arrives.
- **Triggering compaction on `turn-ended` (`viewer/app/sessions.js`):**
  - On `turn-ended`, store `target.context_tokens = Number.isInteger(payload.context_tokens) ? payload.context_tokens : null`.
  - After normal `turn-ended` processing (`deliverReport`, `quiet.arm`, saving `delivered_ids`), before calling `deliver()` on `target`:
    - Check whether `target` should auto-compact:
      1. `target.live && target.ready && target.turn_ended && !held(target) && !target.finished`
      2. `target.provider === 'gemini'` (or connector supports runtime compaction)
      3. Load `settings = await settingsStore.load(hub)`; `limit = settings.compaction_limits?.[target.provider] ?? null` is a positive integer.
      4. `Number.isInteger(target.context_tokens) && target.context_tokens >= limit`
      5. Loop guard: `target.last_compacted_turn_at !== target.turn_ended_at` (cannot trigger twice for the same turn).
    - If all hold:
      - Set `target.compacting = true`, `target.compacting_since = new Date().toISOString()`, `target.last_compacted_turn_at = target.turn_ended_at`, and `await hub.save(thread)`.
      - Call `hub.call(thread.machine, `/v1/sessions/${encodeURIComponent(target.name)}/compact`, 'POST', {}, 15_000)`.
      - If that HTTP call fails (e.g., 409 session stopped or machine unreachable), clear `target.compacting = false`, `delete target.compacting_since`, `await hub.save(thread)`, and fall through to normal `deliver(hub, thread, target)` so queued messages are never blocked by a failed compaction request.
      - If it succeeds, skip `deliver()` for `target` in this turn (delivery will happen as soon as `compact-ended` arrives).
- **Handling `compact-ended` (`viewer/app/sessions.js`):**
  - Handle event `type === 'compact-ended'` in the session event handler:
    - Clear `target.compacting = false` and `delete target.compacting_since`.
    - Update `target.context_tokens = Number.isInteger(payload.context_tokens) ? payload.context_tokens : null`.
    - Do **not** call `quiet.arm()`, do **not** call `deliverReport()`, do **not** modify `owes_reply`, and do **not** trigger another compaction.
    - Save `delivered_ids` + thread, then call `deliver(hub, thread, target)` so any messages queued while compacting are immediately delivered.
- **Quiet-turn safety (`viewer/app/quiet.js` / `viewer/app/sessions.js`):**
  - While `isCompacting(target)` is true, `quiet` checks must not fire a quiet-turn nudge against `target` (if a watched role like `sub-lead` is compacting, skip/defer the quiet check until `compact-ended`).
- **Targeted validation:**
  - `node --test viewer/test/app-compaction.test.js viewer/test/app-quiet.test.js`

### 5. Non-goals & boundaries

- Do not modify `agy`'s binary or add unsupported keys to `~/.gemini/antigravity-cli/settings.json`.
- Do not modify role prompt files (`protocol/app/lead.md`, `protocol/app/sub-lead.md`, etc.) or shrink prompt sizes.
- Do not add a manual "Compact" button to the Agents screen or post chat cards when compaction runs.
- Do not change Kimi or Pi behavior (they ignore `compaction_limit` and have no runtime compaction).
- Do not change existing `claude` or `codex` account/model/provider defaults.

### 6. Targeted validation summary

- `node --test machine/test/connectors-contract.test.js machine/test/char-lib-argv.test.js machine/test/char-redaction.test.js machine/test/agy-submit-recovery.test.js machine/test/session-compaction.test.js`
- `node --test viewer/test/app-settings.test.js viewer/test/app-chat.test.js viewer/test/app-quiet.test.js viewer/test/app-compaction.test.js`
- `npx --prefix viewer playwright test viewer/test/app-settings.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** *(pending)*

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-30: Created `PLAN.md` after `IDEA.md` confirmed (`4ed16e2a`). Messaged `wc-e2552a8c5239-lead` (`Auto-update setting`) to check Settings overlap.
- 2026-11-30: Settled W1 via isolated live `agy` probes: bare `/compact` writes `USER_INPUT` + `CHECKPOINT` (`status: "DONE"`), does not fire `Stop`, and returns to `? for shortcuts` with no extra reply turn; `/compact <text>` triggers an unwanted reply turn. Settled W2 via `claude --help` (`--autocompact <auto|tokens>`, min 100k) and `codex --help` (`-c model_auto_compact_token_limit=<tokens>`).
- 2026-11-30: Pre-review overlap check (`wc.js session leads`) confirmed no new overlapping threads beyond `e2552a8c5239` (settled in D5). Set `status: ready-for-review` and started Round 1 review.

---
slug: agy-aside-support
status: ready-for-review
created: 2026-11-29
---

# Antigravity aside support

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

(None — all settled.)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Skip designer/mockups; no UI layout changes needed. | Existing thread and aside UI (`viewer/pages/aside.js`, `viewer/pages/thread.js`) already enables asides automatically when `capabilities.aside` is true. | defaulted |
| 2 | Pass `--disable-slash-commands`, `--output-format json`, and inline `--settings` with `trustedWorkspaces: [cwd]`, without attaching Wheelchair's generated `--add-dir` project-tools plugin. | Prevents user text starting with `/` from triggering slash commands, avoids workspace trust prompts in headless mode, and avoids loading Wheelchair's generated project-tools plugin during asides. `aside-turns.js` strips `WHEELCHAIR_*` env vars so the global `Stop` hook (`machine/hook.sh agy`) is a safe no-op. | defaulted |
| 3 | Resolve Antigravity model and effort through `codex/model.sh agy-launch` before spawning `agy -p` (falling back to the requested model/effort on failure, matching `connectors/agy/machine.js:70-81`). | Keeps aside model/effort selection consistent with interactive Antigravity sessions. | defaulted |
| 4 | Parse `agy -p --output-format json` stdout for `conversation_id`, `status`, `response`, `denied_actions`, and error/rate-limit strings (`/quota\|rate.?limit\|resource.?exhausted\|429/i`). | Matches `machine/test/fixtures/agy/aside.json`, `plan-output.json.txt`, and `connectors/agy/machine.js:134`. | defaulted |
| 5 | Start a fresh Antigravity conversation per aside seeded with a bounded excerpt of the main thread's conversation up to the selected message, then resume that new aside conversation ID on follow-ups. | Keeps the live lead's conversation completely isolated since `agy` has no native fork flag. | user |
| 6 | Require Full access in Settings for Antigravity asides; refuse read-only Antigravity asides cleanly on both the hub and machine service. Updated `IDEA.md` "What good looks like" to match. | `agy` lacks a read-only filesystem sandbox or tool-restriction flag, so requiring Full access avoids a false promise of read-only enforcement. | idea-change |
| 7 | Clarify that omitting `--add-dir` skips Wheelchair's generated plugin while global/workspace Antigravity MCP servers remain reachable in full-access asides (Accepted Risk); keep already-accepted turns polling by `turn_id` even if Settings switches back to Read only, blocking only new turns and unaccepted `404` dispatches. | `agy` has no CLI flag to suppress global/workspace MCP discovery, and polling accepted turns prevents lost replies or duplicate runs when a POST response is dropped. | review-round-1 |

## Spec

### Overview

Enable side conversations (asides) on Antigravity (`agy` / provider `gemini`) threads while keeping all tool-specific behavior behind connector manifest flags and `connectors/agy/` (no tool-name checks outside `connectors/`).

Because `agy` has no native conversation fork flag and no read-only tool-restriction flag:
1. Antigravity asides **require `aside_access === 'full'` in Settings**, enforced on both the hub (`viewer/app/asides.js`) and the machine service (`machine/lib/aside-turns.js`).
2. Each Antigravity aside starts a **fresh headless `agy -p` conversation** seeded with a bounded excerpt of the main thread's chat history up to the anchored message, then resumes that new aside conversation ID on follow-up turns.

### 1. Connector Contract, Manifest, Registry, and Documentation

**Files:**
- `connectors/contract.js`
- `connectors/README.md`
- `connectors/agy/manifest.js`
- `connectors/registry.json` (regenerated via `node connectors/export.js`)

**Requirements:**
1. Add two optional boolean manifest fields to `connectors/contract.js` (`validateManifest` and header comment) and document them in `connectors/README.md` ("Behaviour flags and the rest" and "Aside members"):
   - `asideRequiresFullAccess`: boolean, defaulted `false`. Allowed only when `capabilities.aside` is `true`; if present when `capabilities.aside` is `false`, `validateManifest` throws `${m.cli}: asideRequiresFullAccess`.
   - `asideSeedContext`: boolean, defaulted `false`. Allowed only when `capabilities.aside` is `true`; if present when `capabilities.aside` is `false`, `validateManifest` throws `${m.cli}: asideSeedContext`.
2. Update `connectors/agy/manifest.js`:
   - Set `capabilities.aside: true`.
   - Add `asideParentField: "agy_conversation_id"`.
   - Add `asideRequiresFullAccess: true`.
   - Add `asideSeedContext: true`.
3. Regenerate `connectors/registry.json` with `node connectors/export.js` so `node connectors/export.js --check` exits 0.
4. Keep `viewer/app/providers.js` shape unchanged (`PROVIDERS.gemini.asideFork` automatically becomes `true` from `m.capabilities.aside`).

### 2. Hub-Side Access Gating, Context Seeding, and Response Sanitization

**Files:**
- `viewer/app/asides.js`
- `viewer/app/routes.js`

**Requirements:**
1. **Require Full access at creation (`create` in `viewer/app/asides.js`)**:
   - Read `const manifest = connectors.byProvider(provider);`.
   - After the existing `PROVIDERS[provider]?.asideFork === false` check, if `manifest?.asideRequiresFullAccess` is true:
     - Load settings via `await settings.load(hub)`.
     - If `saved.aside_access !== 'full'`, throw `appError(400, \`Side conversations on ${PROVIDERS[provider].label} require Full access in Settings\`)`.
2. **Require Full access before dispatching new turns (`claim` and `call` in `viewer/app/asides.js`)**:
   - **Never discard an existing `aside.turn` (`dispatching` or `running`) before checking the machine**: an already-created `turn_id` may have been accepted by the machine even if the original POST response was lost.
   - In `claim(hub, id)`:
     - When `!aside.turn && aside.status === 'open' && aside.pending.length && !aside.failed`: if `connectors.byProvider(aside.provider)?.asideRequiresFullAccess` is true, load `saved = await settings.load(hub)` and if `saved.aside_access !== 'full'`, do **not** pop `aside.pending` or create `aside.turn`; set `aside.failed = \`Side conversations on ${PROVIDERS[aside.provider].label} require Full access in Settings\``, save the thread, and `continue`.
     - When `aside.turn` already exists (`dispatching` or `running`), keep including it in `items` so `call()` polls `GET /v1/aside-turns/:turnId` first.
   - In `call(hub, id, item)`:
     - Only on the `404` branch when `item.state === 'dispatching'` (meaning the machine confirmed it has no record of `item.turnId` and we are about to send a brand-new `POST /v1/aside-turns`): after confirming `held`, if `connectors.byProvider(item.body.provider)?.asideRequiresFullAccess` is true, re-check `const saved = await settings.load(hub)`. If `saved.aside_access !== 'full'`, do **not** POST; return `{ state: 'failed', error: \`Side conversations on ${PROVIDERS[item.body.provider].label} require Full access in Settings\`, limit: false }` so `pass()` runs `applyResult` (restoring `turn.message` to `aside.pending`, setting `aside.failed`, and clearing `aside.turn`).
3. **Seeded main-thread context (`asideSeedContext` in `viewer/app/asides.js`)**:
   - Add a pure helper `buildSeedContext(items, messageId, maxChars = 16000)` in `viewer/app/asides.js`:
     - Find the index `anchorIdx` in `items` where `item.type === 'assistant' && item.id === messageId`.
     - Take `items.slice(0, anchorIdx + 1)` and keep only entries where `(item.type === 'human' || item.type === 'assistant')` and `typeof item.text === 'string' && item.text.trim().length > 0` (matching `connectors/hub-common.js:122-125` where user messages have `type: 'human'`).
     - Format each kept entry as `${item.type === 'human' ? 'User' : 'Assistant'}:\n${item.text.trim()}`.
     - Join entries from newest to oldest (walking backward from the anchored message) until adding the next earlier entry would exceed `maxChars` (accounting for the `\n\n` separator and the truncation prefix `[...earlier conversation omitted...]\n\n` if any earlier entry is omitted).
     - If even the single anchored message entry alone exceeds `maxChars`, take `'[...earlier conversation omitted...]\n\n'` plus the tail of that entry so the total length is at most `maxChars`.
     - Return the resulting string (or `''` if no text entries exist).
   - In `create(hub, thread, input)`:
     - When `manifest?.asideSeedContext` is true, compute `seed_context = buildSeedContext(chat.items, input.message_id)` and store `seed_context` on the new aside record (omit for providers without `asideSeedContext`).
   - In `prompt(aside, message)`:
     - When `!aside.cli_id && aside.seed_context`, prepend the delimited context block before the normal `[wc:aside ...]` prompt:
       ```text
       [Main thread context — this is a separate side conversation; you are not replying in the main thread]

       <aside.seed_context>

       [End of main thread context]

       <normal prompt>
       ```
     - When `aside.cli_id` is already set (`mode: 'resume'`), do **not** prepend `seed_context`.
4. **Exclude `seed_context` from all HTTP responses (`viewer/app/asides.js`, `viewer/app/routes.js`)**:
   - In `asides.brief(aside)`: strip `seed_context` alongside `history`.
   - In `viewer/app/routes.js` `GET /threads/:id/asides/:asideId` (around line 896): destructure `{ seed_context, ...publicAside } = aside` before returning `{ ...publicAside, heavy_usable: ... }`.
   - In `viewer/app/routes.js` `listThreads` (around lines 778-791): strip `seed_context` from every entry in `thread.asides` (e.g. `asides: thread.asides.map(({ seed_context, ...rest }) => rest)` when `Array.isArray(thread.asides)`) in both full and lean responses.

### 3. Machine-Side Turn Runner Extensions

**Files:**
- `machine/lib/aside-turns.js`

**Requirements:**
1. **Access enforcement in `validate(i)`**:
   - After resolving `adapter = forProvider(i.provider)`, check `const manifest = connectors.byProvider(i.provider);`.
   - If `manifest?.asideRequiresFullAccess && i.access !== 'full'`, throw a 400 error: `bad('full access is required for this provider')`.
2. **Pass `input` to `asidePrepare` and `prepared` to `asideArgv`**:
   - Call `const prepared = adapter.asidePrepare ? await adapter.asidePrepare(runChild, onSpawn, i) : { servers: [] };`.
   - Pass `{ prompt, servers: prepared.servers || [], prepared }` to `adapter.asideArgv(i, { prompt, servers: prepared.servers || [], prepared })`.
   - Existing connectors (`claude`, `codex`, `pi`) remain fully compatible because they ignore the extra parameter/property.

### 4. Antigravity Connector Aside Implementation

**Files:**
- `connectors/agy/machine.js`

**Requirements:**
1. **Shared model/effort resolver**:
   - Extract a shared helper `resolveAgyLaunch(model, effort)` used by both `launchContext` and `asidePrepare`: runs `WHEELCHAIR_AGY_MODEL_SCRIPT || path.join(c.root, 'codex', 'model.sh')` with `['agy-launch', model, ...(effort ? [effort] : [])]` and timeout `Number(process.env.WHEELCHAIR_AGY_LAUNCH_TIMEOUT_MS) || 15000`, parsing `/^([^\t\r\n]+)\t([^\t\r\n]*)\n$/` and falling back to `{ agyLaunchModel: model, agyLaunchEffort: effort }` on any error or non-matching output.
2. **`asideModel`**:
   - Export `asideModel: /^[a-z0-9][a-z0-9._-]{0,63}$/` (matching `manifest.js` `models.hubPattern`).
3. **`asidePrepare(runChild, onSpawn, input)`**:
   - Calls `resolveAgyLaunch(input.model, input.effort)` and returns `{ servers: [], agyLaunchModel, agyLaunchEffort }`.
4. **`asideArgv(input, context)`**:
   - Reads `model = context.prepared?.agyLaunchModel ?? input.model` and `effort = context.prepared?.agyLaunchEffort ?? input.effort` (ignoring empty-string effort).
   - Returns:
     ```js
     [
       'agy',
       '-p',
       '--output-format', 'json',
       '--disable-slash-commands',
       '--settings', JSON.stringify({ trustedWorkspaces: [input.cwd] }),
       '--dangerously-skip-permissions',
       ...(model ? ['--model', model] : []),
       ...(effort ? ['--effort', effort] : []),
       ...(input.mode === 'resume' ? ['--conversation', input.from] : []),
     ]
     ```
   - Never passes `--conversation` when `input.mode === 'fork'`, so `agy` always creates a fresh, isolated conversation.
   - Never passes `--add-dir` for Wheelchair's generated project-tools MCP plugin. (Global `~/.gemini/config/mcp_config.json` and workspace-discovered plugins remain reachable because `agy` has no flag to disable them; see Accepted Risks.)
5. **`asideMessage(input, prompt, message)`**:
   - Returns `input.mode === 'fork' ? \`${prompt}\n\n${message}\` : message`.
   - On `fork`, this delivers the `protocol/app/aside.md` role pointer + user writing style (`prompt`), followed by the seeded main-thread context + `[wc:aside ...]` + `Your access is full.` (`message`) over stdin.
   - On `resume`, this delivers just `message` over stdin.
6. **`asideResult(input, result)`**:
   - Helper `parseAgyJson(out)`: tries `JSON.parse(out.trim())`; if that fails, scans lines of `out` from the end for the last line that parses as a non-null plain JSON object.
   - Rate-limit regex: `const LIMIT_RE = /quota|rate.?limit|resource.?exhausted|429/i;` (matching `hookEvent` in `connectors/agy/machine.js:134`).
   - Determine `limit = LIMIT_RE.test([parsed?.error, result.err, result.out].filter(Boolean).join('\n'))`.
   - Extract `convId = typeof parsed?.conversation_id === 'string' && parsed.conversation_id.trim() ? parsed.conversation_id.trim() : null`.
   - Extract `reply = typeof parsed?.response === 'string' ? parsed.response.trim() : ''`.
   - **Success**: `result.code === 0 && parsed?.status === 'SUCCESS' && reply.length > 0 && (input.mode === 'resume' || Boolean(convId))`:
     - Return `{ state: 'ok', reply, conversation_id: convId || input.from, limit: false }`.
   - **Blocked/denied tool action with empty response**: `parsed?.status === 'SUCCESS' && !reply && Array.isArray(parsed.denied_actions) && parsed.denied_actions.length > 0`:
     - Return `{ state: 'failed', error: 'Antigravity blocked a tool action in headless mode', limit: false }`.
   - **Other failures**:
     - Pick error message in order: non-empty `parsed?.error`, last non-empty line of `result.err`, or `'Antigravity ended without a reply'` (or `'Antigravity failed'` when `result.code !== 0`).
     - Return `{ state: 'failed', error, limit }`.
   - Note: `asideNewId` is **not** exported (since `agy -p` generates its own conversation ID).

### 5. Edge Cases & Non-Goals

- **Restart recovery**: Handled automatically by `machine/lib/aside-turns.js` (`WHEELCHAIR_ASIDE_TURN` env var + `aside-turns.json` persistence + kill on restart). No Antigravity-specific restart code is needed.
- **Stop hook isolation**: `machine/lib/aside-turns.js:101` strips all `WHEELCHAIR_*` env vars before spawning, so Antigravity's global `~/.gemini/config/hooks.json` (`machine/hook.sh agy`) sees no `WHEELCHAIR_SESSION_TOKEN` and exits 0 immediately without affecting any live lead session.
- **Think harder / Retry / Summarize / Draw**:
  - Retry on a failed first turn keeps `aside.cli_id === null` (`mode: 'fork'`), re-sending `seed_context` cleanly.
  - Think harder after a successful turn keeps `aside.cli_id` (`mode: 'resume'`) and switches to the `heavy` model slot.
  - Summarize (`kind: 'control'`) and Draw (`wc-graph` parsing) work unchanged through `viewer/app/asides.js`.
- **Non-goals**: Kimi Code aside support, modifying `agy` itself, UI redesign, or read-only enforcement for Antigravity.

### 6. Tests to Update and Add

1. `machine/test/connectors-contract.test.js`:
   - Update `provider snapshot remains unchanged` (`PROVIDERS.gemini.asideFork: true`).
   - Add contract validation tests confirming `asideRequiresFullAccess` and `asideSeedContext` are accepted as booleans when `capabilities.aside` is true and rejected when `capabilities.aside` is false or non-boolean.
2. `machine/test/char-lib-basics.test.js`:
   - Update `aside provider eligibility and model validation` (line 21): only `kimi` throws `invalid provider`; `gemini` rejects `access: 'read-only'` / omitted `access` with `full access is required for this provider`, accepts `access: 'full'` with a valid Antigravity model (e.g. `gemini-3.8-flash`), and rejects invalid model strings (`''`, `'space model'`, `'UPPER/model'`, `'vendor/model'`).
3. `machine/test/aside-turns.test.js`:
   - Add tests for `provider: 'gemini'` covering:
     - `fork` mode: spawns `agy -p --output-format json --disable-slash-commands --settings ... --dangerously-skip-permissions --model ... --effort ...` without `--conversation`, prepends role pointer on stdin, parses `conversation_id` and `response` (including a fixture-style stdout with a warning line before JSON).
     - `resume` mode: passes `--conversation <from>`, sends only `message` on stdin without re-prepending role pointer.
     - `access: 'read-only'` or omitted `access` rejected with 400 `'full access is required for this provider'`.
     - Rate-limit error returns `{ state: 'failed', limit: true }`.
     - `status: 'SUCCESS'` with empty `response` and `denied_actions` returns `{ state: 'failed', limit: false }` (not `ok`).
     - `agy-launch` model/effort resolution via `WHEELCHAIR_AGY_MODEL_SCRIPT` (and fallback when script fails).
4. `viewer/test/char-hub-dispatch.test.js`:
   - Update `aside fork chooses each supported parent and rejects unsupported providers`:
     - Only `kimi` is rejected as unsupported.
     - `gemini` is rejected with 400 `"Side conversations on Antigravity require Full access in Settings"` when `aside_access` is `'read-only'`, and succeeds with `fork_parent: 'agy-parent'` when `aside_access` is `'full'`.
5. `viewer/test/app-asides.test.js`:
   - Update the existing `gemini` assertion at line 152 (which previously expected `"Side conversations aren't available on Antigravity sessions yet"`): verify it returns 400 `"Side conversations on Antigravity require Full access in Settings"` under default read-only settings and succeeds (201, `fork_parent: 'agy-parent'`) once `aside_access` is set to `'full'` (keeping `kimi` as the unsupported-provider assertion).
   - Add unit tests for Antigravity (`provider: 'gemini'`) covering:
     - `buildSeedContext` / `create` using real parsed Antigravity transcript items (`connectors.hub('agy').parseChat` / `chat.transcriptItems('agy', ...)`, producing `type: 'human'` and `type: 'assistant'` items): confirms both Collin's messages and the lead's replies up to the anchored message are included, messages after the anchor are omitted, and history exceeding 16,000 chars is trimmed from the front with `[...earlier conversation omitted...]`.
     - `seed_context` is absent from `POST /asides`, `GET /asides/:id`, and `GET /threads` (both full and `?view=list`).
     - First turn (`mode: 'fork'`) prepends the main-thread context block; second turn (`mode: 'resume'` after `cli_id` is saved) does not prepend it.
     - Switching `aside_access` back to `'read-only'` before a new turn fails the aside cleanly without dispatching and keeps `pending` intact, while an already-accepted `dispatching` turn (simulated by a lost POST where `GET /v1/aside-turns/:id` returns `running` or `ok`) still finishes and records its reply without discarding or duplicating it.

### 7. Targeted Validation Commands

```bash
node connectors/export.js --check
node --test machine/test/connectors-contract.test.js machine/test/char-lib-basics.test.js machine/test/name-guard.test.js machine/test/aside-turns.test.js machine/test/adapters-loaded.test.js
node --test viewer/test/char-hub-dispatch.test.js viewer/test/app-asides.test.js viewer/test/minimal-manifest.test.js
npm --prefix viewer run test:browser -- test/app-asides.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Global (`~/.gemini/config/mcp_config.json`) or workspace-discovered Antigravity MCP servers remain reachable during full-access Antigravity asides even though Wheelchair omits its `--add-dir` project-tools plugin. | `agy` has no CLI flag to suppress global or workspace MCP discovery, and Antigravity asides explicitly require Full access in Settings (Decision 6). | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Run a real headless `agy -p --output-format json --disable-slash-commands --settings '{"trustedWorkspaces":["<cwd>"]}' --dangerously-skip-permissions` turn via stdin and a follow-up `--conversation <id>` turn via stdin against the installed `agy` CLI to confirm a fresh conversation ID is created and resumed with context intact. | review-round-1 |

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes.

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | `buildSeedContext` filters on `type === 'user'`, but `connectors/hub-common.js:122-125` labels Collin's messages `type: 'human'`, dropping all user messages. | upheld | Changed Spec §2.3 to filter and format on `type === 'human'` and required §6.5 tests to use parsed Antigravity transcript items. |
| mechanics | blocking | Duplicate of intent finding: seed filter uses `'user'` instead of `'human'`. | upheld | Fixed in Spec §2.3 and §6.5. |
| mechanics | blocking | Two existing tests (`machine/test/char-lib-basics.test.js:21`, `viewer/test/app-asides.test.js:152`) assert `gemini` is unsupported and were missing from §6/§7. | upheld | Added `machine/test/char-lib-basics.test.js` to §6.2 and §7, and specified the `viewer/test/app-asides.test.js:152` update in §6.5. |
| mechanics | blocking | Omitting `--add-dir` skips Wheelchair's generated plugin, but `agy` still discovers global/workspace MCP servers. | upheld | Corrected Decision 2 and Spec §4.4 to stop claiming global/workspace MCP is disabled; recorded in Accepted Risks (Decision 7). |
| mechanics | major | Access gate in `claim()` discarded `turn.id` before checking if the machine accepted a `dispatching` turn after a lost POST response. | upheld | Updated Spec §2.2 so existing `aside.turn` entries keep polling by `turn_id` and Full access is checked only before creating a new turn (`claim`) or on `404` before a new `POST` (`call`). |
| mechanics | minor | Stripping `seed_context` only in `brief()` leaves it in `GET /threads/:id/asides/:asideId` and `GET /threads`. | upheld | Added Spec §2.4 stripping `seed_context` from `brief()`, `GET /asides/:id`, and `listThreads` in `viewer/app/routes.js`, with route assertions in §6.5. |
| mechanics | minor | `npx --prefix viewer playwright test` runs from repo root and misses `viewer/playwright.config.js`. | upheld | Updated §7 to `npm --prefix viewer run test:browser -- test/app-asides.spec.js`. |
| mechanics | minor | Check once built: verify fresh stdin turn + `--conversation` stdin resume against the installed `agy` CLI. | check-once-built | Added to `## Check Once Built` (#1). |

### Round 2 — 2026-11-29

**Changed since Round 1:**
- Spec §2.3 & §6.5: changed `buildSeedContext` filter from `'user'` to `'human'` (matching `connectors/hub-common.js:122-125`) and required tests to use real parsed Antigravity transcript items.
- Spec §2.2 & §6.5: preserved polling of existing `aside.turn` entries by `turn_id` across Settings access-mode changes; gate Full access only before creating a new turn in `claim()` and on `404` before sending a new `POST` in `call()`.
- Spec §2.4 & §6.5: excluded `seed_context` from `GET /threads/:id/asides/:asideId` and `GET /threads` (full and `?view=list`) in `viewer/app/routes.js` in addition to `brief()`.
- Decision 2, Decision 7, Spec §4.4 & Accepted Risks: clarified that omitting `--add-dir` skips Wheelchair's generated plugin while global/workspace Antigravity MCP servers remain reachable (Accepted Risk).
- Spec §6.2, §6.5 & §7: added updates for `machine/test/char-lib-basics.test.js:21` and `viewer/test/app-asides.test.js:152`, added `char-lib-basics.test.js` to targeted validation, and switched Playwright command to `npm --prefix viewer run test:browser -- test/app-asides.spec.js`.
- Check Once Built #1: added live `agy -p` stdin fork + `--conversation` resume verification.

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-29: IDEA.md confirmed in `thorough` mode. Checked `session leads` — only one other active thread (`8dde1d84ec1a`, Multi-repo projects), no overlap.
- 2026-11-29: Q1 settled (fresh seeded conversation) and Q2 settled (require Full access in Settings; IDEA.md updated to match). Plan ready for review.
- 2026-11-29: Triaged Round 1 (7 upheld findings fixed, 1 check-once-built recorded). Launching Round 2.

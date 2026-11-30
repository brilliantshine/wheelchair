---
slug: agy-aside-support
status: verifying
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
| 8 | Add a provider-neutral note to `protocol/app/aside.md` (and clarify the seed-block header) stating that when an aside's first message includes a `[Main thread context ...]` excerpt block, it only holds a partial text excerpt without tool output or files the lead read, so it should read files in the workspace to fill gaps instead of guessing. | Satisfies `CONTRIBUTING.md:17` and prevents seeded asides from assuming they hold a full copy of the lead's tool history. | review-round-2 |
| 9 | Pass the Antigravity aside prompt as `-p=<text>` in `asideArgv` (with `context.message` passed from `machine/lib/aside-turns.js` and empty stdin from `asideMessage`). | Verification attempt 1 confirmed installed `agy` 1.5.20 requires `-p`'s value on the flag itself and ignores stdin; `-p=<text>` safely handles leading dashes and newlines while staying well under Linux's 128 KiB per-arg limit. | remediation-1 |

## Spec

### Overview

Enable side conversations (asides) on Antigravity (`agy` / provider `gemini`) threads while keeping all tool-specific behavior behind connector manifest flags and `connectors/agy/` (no tool-name checks outside `connectors/`).

Because `agy` has no native conversation fork flag and no read-only tool-restriction flag:
1. Antigravity asides **require `aside_access === 'full'` in Settings**, enforced on both the hub (`viewer/app/asides.js`) and the machine service (`machine/lib/aside-turns.js`).
2. Each Antigravity aside starts a **fresh headless `agy -p` conversation** seeded with a bounded excerpt of the main thread's chat history up to the anchored message, then resumes that new aside conversation ID on follow-up turns.

```mermaid
flowchart TD
  A[User opens an Antigravity side conversation] --> B{Settings has Full access?}
  B -- no --> C[Refuse with message to enable Full access]
  B -- yes --> D[Snapshot bounded main-thread excerpt up to selected message]
  D --> E[Queue first turn and check Full access before dispatch]
  E --> F[Run fresh headless Antigravity turn with role rules and excerpt via -p=<text>]
  F --> G[Save returned conversation ID and reply]
  G --> H[Follow-up turn]
  H --> I{Settings still Full access?}
  I -- no --> J[Mark aside failed and keep pending message for retry]
  I -- yes --> K[Resume saved Antigravity conversation ID without re-sending excerpt]
```

### 1. Connector Contract, Manifest, Registry, Protocol, and API Docs

**Files:**
- `connectors/contract.js`
- `connectors/README.md`
- `connectors/agy/manifest.js`
- `connectors/registry.json` (regenerated via `node connectors/export.js`)
- `protocol/app/aside.md`
- `protocol/app/AGENTS.md`
- `viewer/app/API.md`
- `machine/API.md`

**Requirements:**
1. Add two optional boolean manifest fields to `connectors/contract.js` (`validateManifest` and header comment) and document them in `connectors/README.md` ("Behaviour flags and the rest" and "Aside members"):
   - `asideRequiresFullAccess`: boolean, defaulted `false`. Allowed only when `capabilities.aside` is `true`; if present when `capabilities.aside` is `false`, `validateManifest` throws `${m.cli}: asideRequiresFullAccess`.
   - `asideSeedContext`: boolean, defaulted `false`. Allowed only when `capabilities.aside` is `true`; if present when `capabilities.aside` is `false`, `validateManifest` throws `${m.cli}: asideSeedContext`.
   - Also update `connectors/README.md:134-139` ("Aside members") to document the 3rd `input` argument passed to `asidePrepare(runChild, onSpawn, input)` and the `prepared` property passed in `asideArgv(input, context)`.
2. Update `connectors/agy/manifest.js`:
   - Set `capabilities.aside: true`.
   - Add `asideParentField: "agy_conversation_id"`.
   - Add `asideRequiresFullAccess: true`.
   - Add `asideSeedContext: true`.
3. Regenerate `connectors/registry.json` with `node connectors/export.js` so `node connectors/export.js --check` exits 0.
4. Keep `viewer/app/providers.js` shape unchanged (`PROVIDERS.gemini.asideFork` automatically becomes `true` from `m.capabilities.aside`).
5. Update `protocol/app/aside.md` and `protocol/app/AGENTS.md`:
   - In `protocol/app/aside.md` opening paragraph (around lines 4–6) and "Each message" (around lines 17–22), add a provider-neutral rule:
     - When your first message includes a `[Main thread context ...]` excerpt block instead of a native forked history, you only have that text excerpt (without tool output, briefs, or files the lead read); do not guess missing details—read files in the workspace to fill gaps (and still never ask the user to re-explain what is already in the excerpt).
     - Update the "Each message" header description (`protocol/app/aside.md:17-20`) to allow the optional `[Main thread context ...]` excerpt block before the `[wc:aside ...]` header line on a seeded first turn.
   - Update `protocol/app/AGENTS.md:21` so the `aside.md` row describes an aside as a copy or seeded excerpt of the lead's conversation (read-only by default, full access when enabled).
6. Update HTTP contract docs:
   - `viewer/app/API.md:14` (`POST /threads/:id/asides`): state that Kimi Code sessions return `400`, and providers that require full access (Antigravity) return `400` unless Settings has `aside_access: "full"` (also removing the stale mention of OpenRouter returning `400`).
   - `machine/API.md:24` (`POST /v1/aside-turns`): note that `access: "full"` also runs Antigravity with `--dangerously-skip-permissions`, and providers declaring `asideRequiresFullAccess` (Antigravity) reject requests without `access: "full"` with `400`.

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
     - Only on the `404` branch when `item.state === 'dispatching'` (meaning the machine confirmed it has no record of `item.turnId` and we are about to send a brand-new `POST /v1/aside-turns`): after confirming `held`, if `connectors.byProvider(item.body.provider)?.asideRequiresFullAccess` is true, re-read `const saved = await settings.load(hub)`.
       - If `saved.aside_access !== 'full'`, do **not** POST; return `{ state: 'failed', error: \`Side conversations on ${PROVIDERS[item.body.provider].label} require Full access in Settings\`, limit: false }` so `pass()` runs `applyResult` (restoring `turn.message` to `aside.pending`, setting `aside.failed`, and clearing `aside.turn`).
       - If `saved.aside_access === 'full'`, set `item.body.access = 'full'` from the fresh Settings read before sending `POST /v1/aside-turns` (so a stale `'read-only'` captured earlier in `claim()` cannot trigger a spurious machine 400).
3. **Seeded main-thread context (`asideSeedContext` in `viewer/app/asides.js`)**:
   - Add a pure helper `buildSeedContext(items, messageId, maxChars = 16000)` in `viewer/app/asides.js`:
     - Constant `const OMISSION = '[...earlier conversation omitted...]\n\n';`.
     - Find the index `anchorIdx` in `items` where `item.type === 'assistant' && item.id === messageId`.
     - Take `items.slice(0, anchorIdx + 1)` and keep only entries where `(item.type === 'human' || item.type === 'assistant')` and `typeof item.text === 'string' && item.text.trim().length > 0` (matching `connectors/hub-common.js:122-125` where user messages have `type: 'human'`).
     - Format each kept entry as `${item.type === 'human' ? 'User' : 'Assistant'}:\n${item.text.trim()}`.
     - If no formatted entries exist, return `''`.
     - Walk **backward** from the last entry (the anchored message) to index `0` selecting which entries fit:
       - If all entries joined with `'\n\n'` fit within `maxChars`, return `entries.join('\n\n')` in chronological order (no omission prefix).
       - Otherwise, an omission prefix will be prepended, so budget `const budget = Math.max(0, maxChars - OMISSION.length)`.
       - Collect entries walking backward from the last entry into `selected` as long as joining them with `'\n\n'` stays `<= budget`.
       - Reverse `selected` back into **chronological order** (oldest retained message first, anchored message last).
       - If `selected` is empty (meaning the anchored message alone exceeds `budget`), set the body to `budget > 0 ? entries[entries.length - 1].slice(-budget) : ''`.
       - Return `OMISSION + body` (guaranteed length `<= maxChars` when `maxChars >= OMISSION.length`).
   - In `create(hub, thread, input)`:
     - When `manifest?.asideSeedContext` is true, compute `seed_context = buildSeedContext(chat.items, input.message_id)` and store `seed_context` on the new aside record (omit for providers without `asideSeedContext`).
   - In `prompt(aside, message)`:
     - When `!aside.cli_id && aside.seed_context`, prepend the delimited context block before the normal `[wc:aside ...]` prompt:
       ```text
       [Main thread context — partial text excerpt of the main thread (no tool output or files the lead read); this is a separate side conversation, not a reply in the main thread. Read files in the workspace if you need details not shown below.]

       <aside.seed_context>

       [End of main thread context]

       <normal prompt>
       ```
     - When `aside.cli_id` is already set (`mode: 'resume'`), do **not** prepend `seed_context`.
4. **Exclude `seed_context` from all HTTP responses (`viewer/app/asides.js`, `viewer/app/routes.js`)**:
   - In `asides.brief(aside)`: strip `seed_context` alongside `history`.
   - Export a small helper (or use a local helper in `viewer/app/routes.js`) to strip `seed_context` from an aside or an array of asides, and apply it in:
     - `GET /threads/:id/asides/:asideId` (`viewer/app/routes.js:896`)
     - `listThreads` (`viewer/app/routes.js:778-791`), both full and `?view=list`
     - `POST /threads/:id/open` (`viewer/app/routes.js:1001-1005`), in `clean(thread)`

### 3. Machine-Side Turn Runner Extensions

**Files:**
- `machine/lib/aside-turns.js`

**Requirements:**
1. **Access enforcement in `validate(i)`**:
   - After resolving `adapter = forProvider(i.provider)`, check `const manifest = connectors.byProvider(i.provider);`.
   - If `manifest?.asideRequiresFullAccess && i.access !== 'full'`, throw a 400 error: `bad('full access is required for this provider')`.
2. **Pass `input` to `asidePrepare` and `message` / `prepared` to `asideArgv`**:
   - Call `const prepared = adapter.asidePrepare ? await adapter.asidePrepare(runChild, onSpawn, i) : { servers: [] };`.
   - Pass `{ prompt, message, servers: prepared.servers || [], prepared }` to `adapter.asideArgv(i, { prompt, message, servers: prepared.servers || [], prepared })`.
   - Existing connectors (`claude`, `codex`, `pi`) remain fully compatible because they ignore the extra parameter/properties.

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
   - Builds `text = input.mode === 'fork' ? `${context.prompt}\n\n${context.message}` : context.message`.
   - Returns:
     ```js
     [
       'agy',
       `-p=${text}`,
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
   - Returns `''` (empty stdin), since `agy` 1.5.20 takes the prompt via `-p=<text>` and ignores stdin.
   - On `fork`, `-p=<text>` delivers the `protocol/app/aside.md` role pointer + user writing style (`context.prompt`), followed by the seeded main-thread context + `[wc:aside ...]` + `Your access is full.` (`context.message`).
   - On `resume`, `-p=<text>` delivers just `context.message`.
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
     - `fork` mode: spawns `agy -p=<text> --output-format json --disable-slash-commands --settings ... --dangerously-skip-permissions --model ... --effort ...` without `--conversation`, prepends role pointer in `-p=<text>` with empty stdin, parses `conversation_id` and `response` (including a fixture-style stdout with a warning line before JSON).
     - `resume` mode: passes `--conversation <from>`, sends only `message` in `-p=<text>` (including a prompt starting with `-`) with empty stdin and without re-prepending role pointer.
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
     - `buildSeedContext` / `create` using real parsed Antigravity transcript items (`connectors.hub('agy').parseChat` / `chat.transcriptItems('agy', ...)`, producing `type: 'human'` and `type: 'assistant'` items): confirms both Collin's messages and the lead's replies up to the anchored message are included in **chronological order**, messages after the anchor are omitted, history exceeding 16,000 chars trims older messages from the front with `[...earlier conversation omitted...]\n\n` while keeping total length `<= 16000` (including when the anchor fits alone but exceeds the cap once the omission prefix is added).
     - `seed_context` is absent from `POST /asides`, `GET /asides/:id`, `GET /threads` (both full and `?view=list`), and `POST /threads/:id/open`.
     - First turn (`mode: 'fork'`) prepends the main-thread context block; second turn (`mode: 'resume'` after `cli_id` is saved) does not prepend it.
     - Switching `aside_access` back to `'read-only'` before a new turn fails the aside cleanly without dispatching and keeps `pending` intact; on the `404` branch of a `dispatching` turn, verify zero `POST /v1/aside-turns` calls and an intact `pending` message when Settings is still Read-only, verify `access: 'full'` is refreshed on `POST` when Settings flips from Read-only to Full in flight, and verify an already-accepted `dispatching` turn (where `GET /v1/aside-turns/:id` returns `running` or `ok`) still finishes and records its reply without discarding or duplicating it.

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
| Running a newer hub against an outdated remote `wheelchair-machine` service that does not yet support Antigravity asides could leave an Antigravity aside retrying `400 invalid provider` in `call()`. | Rare path (`realism.md`): requires version skew between hub and a remote machine (`./install.sh` upgrades both services together and `ready.js` flags version mismatches), and matches pre-existing `call()` retry behavior for all providers. | review-round-3 |
| Calling `buildSeedContext` with `maxChars <= OMISSION.length` (40 chars) cannot fit the omission marker within `maxChars`. | Rare path (`realism.md`): `maxChars` is hardcoded to `16000` in production; guarded `budget > 0` prevents `slice(-0)` returning the entire anchor. | review-round-3 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Run a real headless `agy -p=<text> --output-format json --disable-slash-commands --settings '{"trustedWorkspaces":["<cwd>"]}' --dangerously-skip-permissions` turn and a follow-up `--conversation <id>` turn against the installed `agy` CLI to confirm a fresh conversation ID is created and resumed with context intact. | review-round-1 |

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

**Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes.

**Changed since Round 1:**
- Spec §2.3 & §6.5: changed `buildSeedContext` filter from `'user'` to `'human'` (matching `connectors/hub-common.js:122-125`) and required tests to use real parsed Antigravity transcript items.
- Spec §2.2 & §6.5: preserved polling of existing `aside.turn` entries by `turn_id` across Settings access-mode changes; gate Full access only before creating a new turn in `claim()` and on `404` before sending a new `POST` in `call()`.
- Spec §2.4 & §6.5: excluded `seed_context` from `GET /threads/:id/asides/:asideId` and `GET /threads` (full and `?view=list`) in `viewer/app/routes.js` in addition to `brief()`.
- Decision 2, Decision 7, Spec §4.4 & Accepted Risks: clarified that omitting `--add-dir` skips Wheelchair's generated plugin while global/workspace Antigravity MCP servers remain reachable (Accepted Risk).
- Spec §6.2, §6.5 & §7: added updates for `machine/test/char-lib-basics.test.js:21` and `viewer/test/app-asides.test.js:152`, added `char-lib-basics.test.js` to targeted validation, and switched Playwright command to `npm --prefix viewer run test:browser -- test/app-asides.spec.js`.
- Check Once Built #1: added live `agy -p` stdin fork + `--conversation` resume verification.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `protocol/app/aside.md` tells asides they hold a full copy of the lead's conversation and never to re-check missing context, contradicting the 16k text-only seed excerpt (`CONTRIBUTING.md:17`). | upheld | Added Spec §1.5 updating `protocol/app/aside.md` with a provider-neutral partial-excerpt rule and updated the §2.3 seed-block header (Decision 8). |
| mechanics | minor | `POST /threads/:id/open` (`viewer/app/routes.js:1001`) returns `thread` without stripping `seed_context` from `thread.asides`. | upheld | Added `POST /threads/:id/open` to Spec §2.4 sanitization and §6.5 route assertions. |
| mechanics | minor | On the `404` branch in `call()`, refresh `item.body.access = 'full'` from the fresh Settings read before POSTing, and test the `404` branch (0 POSTs + intact pending when Read-only). | upheld | Updated Spec §2.2 and §6.5 to refresh `item.body.access` and cover both `404` branch cases. |
| mechanics | minor | `buildSeedContext` must reverse selected entries back into chronological order before joining and reserve space for the omission prefix whenever earlier messages are omitted (including when anchor fits alone but exceeds cap with prefix). | upheld | Rewrote Spec §2.3 algorithm to select backward, reverse into chronological order, and budget `maxChars - OMISSION.length`, plus §6.5 assertion. |
| mechanics | minor | Update `viewer/app/API.md:14` and `machine/API.md:24` to document Antigravity aside support and its Full-access requirement. | upheld | Added Spec §1.6 covering both API docs. |

### Round 3 — 2026-11-29

**Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes.

**Changed since Round 2:**
- Decision 8, Spec §1.5 & §2.3: added provider-neutral partial-excerpt guidance in `protocol/app/aside.md` and clarified the `[Main thread context ...]` header.
- Spec §1.6: added updates to `viewer/app/API.md:14` and `machine/API.md:24` documenting Antigravity aside support and its Full-access requirement.
- Spec §2.2 & §6.5: refreshed `item.body.access = 'full'` from the fresh Settings read on the `404` branch in `call()` before POSTing, and added `404`-branch unit test assertions.
- Spec §2.3 & §6.5: clarified `buildSeedContext` to select backward, reverse into chronological order before joining, and budget `maxChars - OMISSION.length` whenever any earlier entry is omitted.
- Spec §2.4 & §6.5: added `POST /threads/:id/open` (`viewer/app/routes.js:1001-1005`) to `seed_context` sanitization and route assertions.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Spec §1.5 said "starts with" a `[Main thread context ...]` block, but stdin starts with the role pointer and writing style first. | upheld | Updated Spec §1.5 and Decision 8 wording to "includes a `[Main thread context ...]` excerpt block". |
| mechanics | major | Hub upgrade against an outdated remote machine returns `400 invalid provider` and `call()` retries indefinitely. | accepted-risk | Rare path (`realism.md`): requires version skew between hub and a remote machine (`./install.sh` updates both together and `ready.js` flags version mismatches), and matches pre-existing `call()` behavior across all providers. Recorded in Accepted Risks. |
| mechanics | minor | Update `protocol/app/aside.md:17-20` ("Each message") to allow the optional excerpt block before `[wc:aside ...]`. | upheld | Added to Spec §1.5. |
| mechanics | minor | Document `asidePrepare`'s 3rd `input` arg and `asideArgv`'s `context.prepared` in `connectors/README.md:134-139`. | upheld | Added to Spec §1.1. |
| mechanics | minor | Update `protocol/app/AGENTS.md:21` router row for `aside.md` to reflect seeded excerpts and full-access option. | upheld | Added to Spec §1.5. |
| mechanics | minor | Rare path: `maxChars === OMISSION.length` gives `budget = 0`, where `slice(-0)` returns the full anchor. | accepted-risk | Rare path (`realism.md`): `maxChars` is hardcoded to `16000` in production; added `budget > 0` guard in Spec §2.3 and recorded in Accepted Risks. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Add connector contract flags, Antigravity manifest/machine aside support, machine aside-turns gating & `asidePrepare` args, `registry.json`, `machine/API.md`, and machine tests | `connectors/contract.js`, `connectors/README.md`, `connectors/agy/manifest.js`, `connectors/registry.json`, `connectors/agy/machine.js`, `machine/lib/aside-turns.js`, `machine/API.md`, `machine/test/{connectors-contract,char-lib-basics,aside-turns}.test.js` | standard / gpt-6.1-terra | `wc-494e1f67881f-worker` | `node connectors/export.js --check` and `node --test machine/test/{connectors-contract,char-lib-basics,name-guard,aside-turns,adapters-loaded}.test.js` | done |
| T2 | Update aside protocol docs for seeded excerpts | `protocol/app/aside.md`, `protocol/app/AGENTS.md` | light / gpt-6-luna | `wc-494e1f67881f-worker-2` | `git diff HEAD~1 -- protocol/app/aside.md protocol/app/AGENTS.md` | done |
| T3 | Add hub-side Full-access gating, bounded seed context, response sanitization, `viewer/app/API.md`, and viewer tests | `viewer/app/asides.js`, `viewer/app/routes.js`, `viewer/app/API.md`, `viewer/test/{char-hub-dispatch,app-asides}.test.js` | standard / gpt-6.1-terra | `wc-494e1f67881f-worker-3` | `node --test machine/test/name-guard.test.js`, `node --test viewer/test/{char-hub-dispatch,app-asides,minimal-manifest}.test.js`, and `npm --prefix viewer run test:browser -- test/app-asides.spec.js` | done |

## Log

- 2026-11-29: IDEA.md confirmed in `thorough` mode. Checked `session leads` — only one other active thread (`8dde1d84ec1a`, Multi-repo projects), no overlap.
- 2026-11-29: Q1 settled (fresh seeded conversation) and Q2 settled (require Full access in Settings; IDEA.md updated to match). Plan ready for review.
- 2026-11-29: Triaged Round 1 (7 upheld findings fixed, 1 check-once-built recorded). Launching Round 2.
- 2026-11-29: Triaged Round 2 (1 major + 4 minor upheld findings fixed). Launching Round 3.
- 2026-11-29: Round 3 clean (0 blocking, 0 major upheld; 4 minor fixes applied, 2 rare paths recorded in Accepted Risks). Added Spec Mermaid diagram, set `status: approved`, Ready check passed (`wc.js session list` ok, `codex/preflight.sh` fresh with 89h remaining).
- 2026-11-29 — T1 accepted (band: scout): connector contract flags, Antigravity manifest/machine aside support, machine aside-turns gating & `asidePrepare` args, `registry.json`, `machine/API.md`, and machine tests merged (22/22 tests pass, `export.js --check` exits 0, no unbriefed choices).
- 2026-11-29 — T2 accepted (band: scout): `protocol/app/aside.md` and `protocol/app/AGENTS.md` updated for seeded excerpts (no unbriefed choices).
- 2026-11-29 — T3 accepted (band: scout): hub Full-access gating, bounded chronological seed context, response sanitization, `viewer/app/API.md`, and viewer tests merged (2/2 name-guard, 35/35 viewer tests, 4/4 Playwright tests pass, no unbriefed choices). Set `status: verifying` and wrote `COMPLETION.md`.
- 2026-11-29 — R1 accepted (band: scout): switched Antigravity aside prompt delivery to `-p=<text>` with empty stdin (`machine/lib/aside-turns.js`, `connectors/agy/machine.js`, `connectors/README.md`, `machine/test/aside-turns.test.js`), 22/22 machine tests pass, no unbriefed choices.
- 2026-11-29 — R2 accepted (band: scout): preserved absent `asides` in `viewer/app/routes.js:779,1003` while sanitizing present asides (44/44 viewer tests including `app-snapshot.test.js` and 2/2 name-guard pass, no unbriefed choices).

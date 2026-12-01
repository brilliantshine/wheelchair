---
slug: project-tools-list
status: done
created: 2026-12-01
---

# Project tools list in settings

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use a unified active tools list (badged by source: Wheelchair, This project, Shared) plus a browseable built-in catalog to add tools that come with wheelchair. | Keeps Project Settings focused on what the project actually uses while keeping built-in tools one tap away without dedicated per-tool buttons. | user |
| 2 | Show project-made folder tools (`.wheelchair/tools/`) and `.mcp.json` servers together in the active list, clearly labeled by type and keeping each kind's existing edit flow (inline form + Save PR for `.mcp.json`; "edit in a thread" for folder tools). | Avoids splitting a project's own tools across two separate sections while preserving existing editing boundaries. | defaulted |
| 3 | Show built-in tool setup notes (such as Unity Editor instructions and Windows prep status) only inside that tool's catalog item and its active card when added, removing the always-visible Unity paragraph from Project Settings. | Prevents non-Unity projects from seeing Unity-specific setup instructions. | defaulted |
| 4 | Built-in wheelchair tools are catalog presets that add their entry to the project's `.mcp.json` (saved via PR), running optional machine-side prep (such as Unity's Windows `uvx` lookup/fetch) when added. | Keeps existing Unity `.mcp.json` setups 100% compatible, shares config in the repo across machines, and reuses the existing Save/PR flow. | user |
| 5 | Agreed desktop (`docs/plans/project-tools-list/artifacts/project-tools-desktop.html`, 1100x900) and phone (`docs/plans/project-tools-list/artifacts/project-tools-phone.html`, 390x844) mockups. | Collin approved the unified active tools list and collapsible wheelchair tools catalog layout. | user |
| 6 | Keep built-in tool catalog definitions in `machine/lib/builtin-tools.js`, returned by `/v1/project-tools/read` as `builtin_tools` and prepared via `/v1/project-tools/builtin-prep` (keeping `/v1/project-tools/unity-prep` as a backwards-compatible alias). | Makes adding future built-in tools a single registry entry on the machine with zero hardcoded tool-specific UI in `viewer/pages/project-tools.js`. | defaulted |
| 7 | Watch List #1 settled: `machine/lib/win-prompt.js` detects Unity via `args.includes('mcp-for-unity')`; built-in MCP for Unity continues to write the exact same `args` array so launch-time Unity prompts keep working unchanged. | Verified against `machine/lib/win-prompt.js:8`. | defaulted |
| 8 | Watch List #2 settled: update `docs/guide/projects-and-tools.md`, `docs/guide/README.md`, `viewer/AGENTS.md`, and `machine/AGENTS.md` in the same change per `CONTRIBUTING.md`. | Required by repo law when user-facing behavior or file ownership changes. | defaulted |
| 9 | Reserve existing folder-tool names alongside `.mcp.json` keys when auto-allocating a built-in server name (`unity`, `unity-2`, ...). | Prevents adding a built-in server from silently shadowing an existing project or shared folder tool with the same name. | review-round-1 |
| 10 | Keep `Runs on Windows` in the server card body below URL/headers rather than moving it into the card header. | Preserves the existing help line and live Windows status block underneath the checkbox cleanly. | user |

## Spec

### Overview flow

```mermaid
flowchart TD
  A[Open Project Settings Tools tab] --> B[Machine reads project tools, folder tools, keys, and built-in catalog]
  B --> C{Editable tools mode?}
  C -- "no (unreadable, keys-only, unreachable)" --> D[Show notice or start-over box, folder tools in unified list, and Keys]
  C -- "yes (.mcp.json ok or missing)" --> E[Show unified active tools list, Actions bar, Keys, and Save bar]
  E --> F[Click Browse wheelchair tools]
  F --> G[Toggle built-in catalog open]
  G --> H[Click Add on a built-in tool]
  H --> I{Needs machine prep?}
  I -- no --> J[Add preset to draft .mcp.json and repaint list + catalog + Save]
  I -- yes --> K[Lock view and call machine builtin-prep]
  K --> L{Entry returned?}
  L -- no --> M[Show error on catalog row]
  L -- yes --> N[Add draft if not already matched and repaint list + catalog + Save]
  N --> O{Fetch status returned?}
  O -- no --> P[Done until user saves PR]
  O -- "running" --> Q[Show machine status and poll every 3s until ready or failed]
  O -- "ready or failed" --> R[Show status on active card and catalog row]
```

### Mockups

- `docs/plans/project-tools-list/artifacts/project-tools-desktop.html` — Project Settings Tools tab (desktop, expanded built-in catalog, unified active tools list, Keys, Save bar), `1100x900`
- `docs/plans/project-tools-list/artifacts/project-tools-phone.html` — Project Settings Tools tab (phone, stacked active tools list, collapsed catalog), `390x844`

Mockup clarifications:
- In the phone mockup, `.catalog{display:none}` illustrates the initial collapsed state; in the real app, **Browse wheelchair tools** toggles the catalog open and closed at all viewport widths, stacking catalog rows cleanly on narrow screens (`<=600px`).
- The `Runs on Windows` checkbox shown on the Unity card in the mockups is illustrative of the existing loopback-HTTP control; in the real app, `Runs on Windows` continues to appear only on loopback HTTP entries (`windowsTarget`), never on stdio entries such as MCP for Unity.
- The Save bar stays at the bottom of the `Tools` section, above `Keys on this machine`, matching existing behavior (Keys save immediately on this machine rather than via the `.mcp.json` Save PR bar); the mockups' placement below Keys is illustrative.

### 1. Built-in tools registry (`machine/lib/builtin-tools.js`)

Create `machine/lib/builtin-tools.js` as the single registry for tools that ship with wheelchair. Adding a future built-in tool requires adding one entry here (plus an optional `prepare` handler if it needs machine-side setup) with no changes to `viewer/pages/project-tools.js`.

Export:
- `listBuiltinTools()`: returns an array of plain JSON-safe catalog descriptors:
  - `id` (string): stable identifier (e.g. `'unity'`).
  - `name` (string): human-readable title (e.g. `'MCP for Unity'`).
  - `default_server_name` (string): preferred `.mcp.json` server key (e.g. `'unity'`).
  - `description` (string): one-line plain summary.
  - `setup` (`{ text: string, link_label?: string, link_url?: string } | null`): optional concise setup note and external documentation link.
  - `prep` (boolean): `true` if adding calls `/project-tools/builtin-prep`; `false` if `entry` is ready to add directly.
  - `entry` (object | null): static `.mcp.json` server object when `prep` is `false`; `null` when `prep` builds it.
  - `match` (`{ kind?: 'stdio' | 'http', args_include?: string[], command?: string, url?: string }`): declarative matcher used by the UI to recognize a valid existing `.mcp.json` entry as this built-in tool.
- `getBuiltinTool(id)`: returns the internal descriptor or `null`.
- `prepareBuiltinTool(id, ctx, input)`:
  - `ctx` is `{ getUnityPrep: () => fn }` (or `{ unityPrep: fn }`) supplied by `machine/service.js` so built-in prep shares the service's lazy `this.unityPrep` instance (`createUnityPrep({ detected: this.win.detected, winEnv: this.win.winEnv })`) with `/v1/project-tools/unity-prep`, keeping one `uvx` lookup cache and one in-flight fetch state.
  - If `id` is missing or not a non-empty string, returns `{ status: 400, body: { error: 'id is required' } }`.
  - If unknown `id`, returns `{ status: 404, body: { error: 'unknown built-in tool' } }`.
  - If `!tool.prep`, returns `{ status: 200, body: { entry: structuredClone(tool.entry) } }`.
  - If `tool.prep`, invokes `await tool.prepare(ctx, input)` and returns `{ status, body }`.

Initial entry in `BUILTIN_TOOLS`:
- **`unity`**:
  - `id: 'unity'`
  - `name: 'MCP for Unity'`
  - `default_server_name: 'unity'`
  - `description: 'Connect agents to the Unity Editor to work with your project.'`
  - `setup`:
    - `text: 'Install the Unity package, commit it so every Windows copy has it, and set transport to Stdio (once per Windows user). Each agent opens Unity on its own copy.'`
    - `link_label: 'Setup instructions'`
    - `link_url: 'https://coplaydev.github.io/unity-mcp/getting-started/install'`
  - `prep: true`
  - `entry: null`
  - `match: { kind: 'stdio', args_include: ['mcp-for-unity'] }`
  - `prepare(ctx, input)`: obtains the shared `unityPrep` function from `ctx` (`ctx.getUnityPrep()`), calls `const res = await unityPrep(input)`, and formats `fetch` (when `res.fetch` is present) with a tool-specific `message`:
    - `ready` -> `'Ready'`
    - `failed` -> `"Couldn't fetch it: " + (res.fetch.reason || 'request failed') + '; the first agent will fetch it instead'`
    - `running` -> `'Getting MCP for Unity ready on Windows…'`
    Returns `{ status: 200, body: { entry: res.command ? { command: res.command, args: ['--from', 'mcpforunityserver', 'mcp-for-unity', '--transport', 'stdio'] } : null, command: res.command ?? null, message: res.message, fetch: res.fetch ? { ...res.fetch, message } : undefined } }`. Because `unity-prep` reports setup failures as HTTP 200 `{ command: null, message }`, returning HTTP 200 with `entry: null` preserves those failure replies identically while keeping all Unity/Windows status wording on the machine side.

### 2. Machine and hub endpoints

- **`machine/lib/project-tools.js`**:
  - Include `builtin_tools: listBuiltinTools()` in the response of `readProjectTools` for all read modes (`tools`, `keys-only`, and `unreachable`).
  - Update the `keys-only` notice wording from `"Tools can't be shown or edited here: pull requests need a GitHub origin"` to `"Wheelchair and custom tools (saved in .mcp.json) can't be shown or edited here: pull requests need a single matching GitHub fetch and push destination"` so it matches the UI's "wheelchair tools" terminology, stays accurate alongside visible folder tools and mismatched fetch/push remotes, and needs no duplicate UI hint.
- **`machine/service.js`**:
  - Extract a small helper `getUnityPrep()` on the service (`this.unityPrep ||= require('./lib/unity-prep').createUnityPrep({ detected: this.win.detected, winEnv: this.win.winEnv }); return this.unityPrep;`).
  - Add `POST /v1/project-tools/builtin-prep` behind the same `this.authorize(request, 'hub')` check as `/v1/project-tools/unity-prep`. Reads `{ id, path, poll }` from the JSON body, calls `prepareBuiltinTool(input?.id, { getUnityPrep: () => this.getUnityPrep() }, { path: input?.path, poll: !!input?.poll })`, and sends `send(response, result.status, result.body)`.
  - Keep `POST /v1/project-tools/unity-prep` using `this.getUnityPrep()` so both routes share the exact same instance and backwards compatibility is preserved.
- **`viewer/app/routes.js`**:
  - Add `'builtin-prep'` to the `/project-tools/*` pass-through allowlist (`['read', 'save', 'remove-key', 'key-status', 'unity-prep', 'builtin-prep', 'windows-status']`).

### 3. Project Settings UI (`viewer/pages/project-tools.js`, `viewer/pages/settings.css`)

Follow the agreed desktop and phone mockups:

- **Remove one-off Unity UI**:
  - Remove the dedicated **Add MCP for Unity** button, the hardcoded Unity setup paragraph below the buttons, and all Unity-specific literals (`addUnity`, `mcpforunityserver`, `coplaydev.github.io`, `Getting MCP for Unity ready...`) from `viewer/pages/project-tools.js`.
  - Remove the separate `Folder tools` section (`<section class="pt-folder-tools">`).
- **Unified `Tools` section**:
  - Render one `<section class="pt-tools-section">` with heading `Tools` and subtitle `Available to threads in this project`.
  - **Mode handling**:
    - Editable `tools` mode (`r.mode === 'tools' && r.source?.state !== 'unreadable'`, which covers **both** `source.state === 'ok'` and `source.state === 'missing'` so a new project with no `.mcp.json` yet can add its first tool): show `Waiting to merge` (when present), file warnings, the **Actions bar**, the collapsible **Built-in catalog panel**, the **Unified active tools list**, the custom tool **form**, and the **Save bar** (at the bottom of the `Tools` section, above `Keys on this machine`).
    - `tools` mode with `r.source?.state === 'unreadable'`: show the existing unreadable-file warning and `Start over` box inside the `Tools` section, hide the Actions bar, catalog, form, and Save bar, and still render folder tools in the unified active tools list below.
    - `keys-only` mode: show `r.notice` (updated in §2 to explain that built-in and custom `.mcp.json` tools require a GitHub origin), hide `.mcp.json` add/edit/catalog controls, and render folder tools + Keys.
    - `unreachable` mode: show `r.notice`, hide `.mcp.json` add/edit/catalog controls, and render folder tools, folder notes, and Keys.
  - **Actions bar** (`.actions`, editable `tools` mode only):
    - **Add custom tool** button (`id="pt-add"`, opens the existing custom `.mcp.json` server form).
    - **Browse wheelchair tools** button (`id="pt-browse-builtin"`, `aria-expanded="true|false"`): always rendered in editable `tools` mode; toggles the built-in catalog panel open/closed at every viewport width (collapsed by default on load).
  - **Built-in catalog panel** (`.pt-catalog`, rendered when toggled open in editable `tools` mode):
    - Header: `Tools from wheelchair` with count (`0 tools`, `1 tool`, `N tools`).
    - When `(state.read.builtin_tools || []).length === 0`: render hint `No built-in tools available on this machine.`
    - Otherwise render one `.pt-catalog-row` per item in `state.read.builtin_tools`:
      - Title (`item.name`), description (`item.description`), and when `item.setup` is present, `item.setup.text` plus external link (`item.setup.link_label` -> `item.setup.link_url`, `target="_blank" rel="noopener"`).
      - Per-item status line (`role="status"`) when `prepStatusById.get(item.id)` is set.
      - Action button:
        - If any server in `state.tools` matches `item.match`, render a disabled button (`Added`).
        - Otherwise render an `Add` button (disabled while `state.busy || state.loading`).
    - Matching rule (`matchBuiltin(entry, item)`): matches when `item.match` has at least one condition and all specified conditions hold:
      - `kind`: when `'stdio'`, requires a non-empty string `entry?.command` and no `entry?.url`; when `'http'`, requires a non-empty string `entry?.url` and no `entry?.command` (so broken/skipped entries missing `command` cannot badge as `Wheelchair` or block adding the preset).
      - `args_include`: `Array.isArray(entry?.args)` and every string in `args_include` is included in `entry.args`.
      - `command`: `entry?.command === item.match.command`.
      - `url`: `entry?.url === item.match.url`.
    - **Server name allocation (`allocateBuiltinName(baseName)`)**:
      - Build a reserved set from `Object.keys(state.tools)` AND all folder tool names `(state.read.folder_tools?.rows || []).map(r => r.name)`.
      - Start with `name = baseName` and try `baseName + '-' + n` (`n = 2, 3, ...`) until `name` is not in the reserved set.
    - **Adding a catalog tool (`addBuiltin(item)`)**:
      - Guard: `if (state.busy || state.loading) return;`
      - If `!item.prep`: validate `isPlain(item.entry)`, allocate a unique name via `allocateBuiltinName(item.default_server_name)`, set `state.tools[name] = structuredClone(item.entry)`, and repaint active tools, catalog, and Save bar.
      - If `item.prep`:
        - Replace the old single `unitySeq` / `unityPollTimer` / `unityMessage` with per-item maps: `prepSeqById` (Map of `id -> integer`), `prepTimersById` (Map of `id -> timeoutId`), and `prepStatusById` (Map of `id -> string`).
        - Bump `const seq = (prepSeqById.get(item.id) || 0) + 1; prepSeqById.set(item.id, seq);`, clear any existing timer for `item.id`, capture `const c = tag();`.
        - Acquire the view busy lock: `setBusy(true)` before `post('/project-tools/builtin-prep', { machine: c.machine, path: c.path, id: item.id })` and `setBusy(false)` in `finally` (preventing concurrent Save or Add clicks while initial prep is in flight).
        - After await: if `prepSeqById.get(item.id) !== seq || !fresh(c)` return.
        - If HTTP `res.status >= 400` or `!body?.entry`: set `prepStatusById.set(item.id, body?.message || body?.error || ('Could not prepare ' + item.name + '.'))`, repaint catalog and active tools, and return without adding an entry.
        - Otherwise recheck whether any draft in `state.tools` already matches `item.match` (e.g., if the user submitted the open custom form via `Keep changes` while prep was in flight). If no matching entry exists yet, allocate a unique server key via `allocateBuiltinName(item.default_server_name)` and set `state.tools[name] = structuredClone(body.entry)`.
        - Always repaint active tools, catalog, and Save bar immediately (including when `body.fetch` is absent, such as non-WSL Unity prep).
        - If `body.fetch` is present, pass it to a shared `handleFetch(fetchState)` handler:
          - Display `fetchState.message` if provided by the machine, otherwise fall back generically (`ready` -> `'Ready'`, `running` -> `'Getting ' + item.name + ' ready…'`, `failed` -> `"Couldn't prepare " + item.name + ': ' + (fetchState.reason || 'request failed')`), store in `prepStatusById.set(item.id, text)`, and repaint active tools and catalog.
          - When `fetchState.state === 'running'`, schedule a 3-second poll (`prepTimersById.set(item.id, setTimeout(...))`) to `POST /project-tools/builtin-prep` with `{ machine: c.machine, path: c.path, id: item.id, poll: true }`. On every poll reply (checking `prepSeqById.get(item.id) === seq && fresh(c)`): if network error (rejected/no status), HTTP `status >= 400`, or `!next.body?.fetch`, call `handleFetch({ state: 'failed', reason: next.body?.message || next.body?.error || 'request failed' })`; otherwise call `handleFetch(next.body.fetch)` so each `running` reply schedules the next poll until `ready` or `failed`.
  - **Prep cancellation**:
    - Clear all timers, bump every sequence counter, and clear `prepStatusById` on `clearView()`, `readProject()` (including same-project reread, since `fresh(c)` alone still passes on reread), and `destroy()`.
    - Whenever a `.mcp.json` entry is removed (`Remove`) or edited (`Edit` save) such that no entry in `state.tools` matches a built-in `item.id` anymore, cancel `prepTimersById.get(item.id)`, bump `prepSeqById`, and delete `prepStatusById.get(item.id)`.
  - **Unified active tools list** (`.pt-tools`):
    - Provide a single repaint function `paintActiveTools()` (aliased/wired from `els.paintFolders` as well) that works in **every** mode (`tools`, `unreadable`, `keys-only`, `unreachable`) so key-status refreshes and key writes/conflicts always update folder card key lines in place without losing unsaved `state.tools` drafts.
    - Render any `state.read.folder_tools?.notes` as hint lines.
    - Render folder tool cards (from `state.read.folder_tools?.rows || []`):
      - Header: `row.name`, source chip `.pt-chip.source` (`This project` when `row.source === 'project'`, `Shared` otherwise), kind chip (`row.kind`).
      - Status line (preserving both existing rules): render only when `!row.key_missing`; when `row.status === 'ok'`, script tools show `Working` (`.pt-folder-good`) and server tools show `"server tools don't work on Kimi or Pi"` (`.pt-warn`); when `row.status !== 'ok'`, show `row.reason` (`.pt-warn`).
      - Body: `row.note` (if present), `row.key_lines` (`.pt-warn` when `row.key_missing`, else `.hint`), and subtle hint `To add or change a folder tool, ask in a thread.`
    - Render `.mcp.json` server cards (only in editable `tools` mode, from `Object.keys(state.tools)`):
      - Check `const builtin = findBuiltinForEntry(state.tools[name])`.
      - Header:
        - If matched: display `builtin.name` (and if `name !== builtin.default_server_name`, show `name` in a `.mono` chip so renamed/numbered entries stay clear), source chip `.pt-chip.source` with `Wheelchair`, and type/kind chip.
        - If not matched: display `name`, source chip `.pt-chip.source` with `This project`, and type/kind chip.
      - Controls: keep existing `Runs on Windows` toggle + status (loopback HTTP entries only), `Edit`, `Remove`, command/URL/rows, key chips, and warnings.
      - Built-in details: if matched, show `prepStatusById.get(builtin.id)` (if set, `role="status"`) and `builtin.setup.text` + external link (if `builtin.setup` is present) inside the card.
    - Empty state (when no folder tools and, in editable `tools` mode, no `.mcp.json` tools exist):
      - Editable `tools` mode: `No tools yet. Add a custom tool, browse wheelchair tools, or ask in a thread to make a folder tool.`
      - `keys-only`, `unreadable`, or `unreachable` mode: `No folder tools yet. Ask in a thread to make one for this project or the shared tools project.`
  - **Preserved sections**:
    - Keep `Waiting to merge`, `Keys on this machine`, `Save` bar (at the bottom of the `Tools` section, above `Keys on this machine`), and bottom notes working identically.
  - **Styling (`viewer/pages/settings.css`)**:
    - Add styles for `.pt-catalog`, `.pt-catalog-head`, `.pt-catalog-row`, `.pt-catalog-body`, `.pt-chip.source`, and responsive mobile layout (`@media (max-width: 600px)`) matching the agreed mockups, ensuring `.pt-catalog` displays cleanly stacked at `<=600px` when toggled open.

### 4. Documentation and routers

- Update `viewer/AGENTS.md` entry for `pages/project-tools.js` to describe the unified tools list and built-in wheelchair tools catalog (replacing "the Add MCP for Unity button").
- Update `machine/AGENTS.md` to add `lib/builtin-tools.js` and mention `/v1/project-tools/builtin-prep`.
- Update `docs/guide/projects-and-tools.md` (`How do I give agents tools?` and any shifted `Source:` line numbers) to mention browsing built-in wheelchair tools alongside project and shared tools in Project Settings, and update `docs/guide/README.md` under `## Projects and tools` per `CONTRIBUTING.md`.

### 5. Compatibility and non-goals

- Existing `.mcp.json` files with a `unity` entry match `unity` via `args_include: ['mcp-for-unity']`, get the `Wheelchair` badge and setup note on their active card, and show as `Added` in the catalog.
- `machine/lib/win-prompt.js` and `machine/lib/folder-tools.js` keep working unchanged because built-in MCP for Unity produces the exact same `.mcp.json` entry (`args: ['--from', 'mcpforunityserver', 'mcp-for-unity', '--transport', 'stdio']`).
- `POST /v1/project-tools/unity-prep` stays supported.
- Non-goals: adding new built-in tools beyond MCP for Unity; changing `.wheelchair/tools/` folder tool discovery, shared tools selection in global Settings, or session-start MCP launch mechanics; migrating existing `.mcp.json` files.

### 6. Validation commands

Targeted unit, service, and browser tests (full suite runs before push via `test-support/full-run.sh`):

- `node --test machine/test/builtin-tools.test.js machine/test/unity-prep.test.js machine/test/project-tools.test.js machine/test/project-tools-service.test.js machine/test/name-guard.test.js`
- `node --test viewer/test/app-project-tools.test.js viewer/test/app-project-tools-card.test.js`
- `npm --prefix viewer run test:browser -- app-project-tools.spec.js`

New and updated tests must cover:
1. `machine/test/builtin-tools.test.js`: `listBuiltinTools()` returns Unity with expected metadata/match rule; `prepareBuiltinTool` returns 400 on missing id, 404 on unknown id, shares `getUnityPrep()` for `unity` (preserving HTTP 200 `{ entry: null, command: null, message }` on failure and attaching `fetch.message` when `fetch` is present), and returns static entries directly for non-prep tools.
2. `machine/test/project-tools.test.js` & `machine/test/project-tools-service.test.js`: `read` includes `builtin_tools` in `tools`, `keys-only` (with updated notice wording), and `unreachable` modes; `POST /v1/project-tools/builtin-prep` validates and dispatches `unity` (sharing cache/fetch state with `unity-prep`) and rejects unknown ids; `POST /v1/project-tools/unity-prep` continues to work.
3. `viewer/test/app-project-tools.test.js` & `viewer/test/app-project-tools.spec.js`:
   - In `viewer/test/app-project-tools.test.js`, add a hub pass-through test for `POST /project-tools/builtin-prep` verifying the selected machine, forwarded request fields (`id`, `path`, `poll`), and returned status and body.
   - Update browser fixture to stub `/project-tools/builtin-prep` alongside `/project-tools/unity-prep`, update the keys-only fixture and assertion to the new §2 notice text, and update folder-tool tests from the removed `.pt-folder-tools` section to the unified `.pt-tools` list (scoping the zero-controls check to folder-tool cards rather than all of `.pt-tools`, and testing the unified empty state with both `folder_tools.rows: []` and `tools: {}`).
   - Verify no standalone "Add MCP for Unity" button or always-visible Unity hint.
   - Verify unified active list renders folder tools (`This project`, `Shared`, preserving Kimi/Pi server warning and `key_missing` suppression of `Working`) and `.mcp.json` tools (`This project`, `Wheelchair`) together, and that key writes/conflicts refresh folder key lines without dropping unsaved `.mcp.json` drafts.
   - Verify adding and saving the first built-in preset works when `.mcp.json` is missing (`source.state === 'missing'`), and that a broken entry with `args: ['mcp-for-unity']` but no `command` is not badged `Wheelchair` and does not disable `Add`.
   - Verify "Browse wheelchair tools" toggles the catalog open/closed at both desktop and phone (`390x844`) widths; adding MCP for Unity acquires the busy lock (blocking Save and repeat Add while in flight), calls `/project-tools/builtin-prep`, adds the `unity` entry and repaints active list + catalog even when `fetch` is omitted (non-WSL), avoids duplicating if the custom form added a matching entry while prep was in flight, polls fetch status across multiple `running -> running -> ready` replies (plus terminal fallback on network/HTTP error), badges it `Wheelchair`, marks it `Added` in the catalog, and removing or editing it away from matching cancels polling and re-enables `Add`. Scope `Ready` assertions in the Windows-status regression tests to the active card (`.pt-tools`) and check catalog status (`.pt-catalog`) separately so an open catalog doesn't cause duplicate-locator ambiguity.
   - Verify suffix allocation (`unity-2`) when an unrelated `.mcp.json` server OR a folder tool already uses `unity`.
   - Verify `keys-only`, `unreadable`, and `unreachable` modes render folder tools and keys without catalog/add buttons.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| During a version skew where the viewer updates before a remote machine updates, `builtin_tools` is absent from `/project-tools/read` and the catalog shows "No built-in tools available on this machine" until that machine updates. | Wheelchair's Ready check already flags mismatched machine versions, and duplicating Unity metadata back into `project-tools.js` would violate IDEA.md's goal of keeping built-in tool definitions out of Project Settings UI code. | review-round-1 |
| A hand-corrupted `.mcp.json` stdio entry whose `args` contains both `'mcp-for-unity'` and a non-string element (e.g. `12`) can still match the Unity built-in badge in the UI even though the launcher rejects non-string `args`. | Rare path: malformed input that neither the Project Tools UI nor any built-in preset ever writes; normal stdio entries always have string arrays. | lead-check |
| Minor sub-12 px layout variance vs the static HTML mockups (72 px vs 61 px folder card height, 10 px vs 7 px card list gap, 164 px/184 px vs 175 px phone action button widths). | Rare path / cosmetic variance within the existing `.pt-tool` / `.pt-tools` CSS design system; desktop and phone captures match the approved layout, hierarchy, alignment, and readability. | lead-check |
| The opt-in `test.skip` screenshot helper `capture folder tool screens` (`viewer/test/app-project-tools.spec.js:1462`) expects the folder-only empty message while `.mcp.json` servers remain in its fixture, and already times out on `main` at the hidden phone sidebar click. | Rare path: opt-in capture helper skipped by default, not run by Spec §6 or `test:browser`, and already failing on `main` at the comparison commit. | lead-check |
| The combined active-list browser test (`viewer/test/app-project-tools.spec.js:1451`) queries `tool(page, 'web')` and `tool(page, 'unity')` without asserting `.pt-tools` has count 1, so it could still pass if someone manually split `.pt-tools` into two lists. | Rare path: the live build creates a single `.pt-tools` list and was verified to render all four tool sources in one unified list with no other gaps. | lead-check |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `unity` `prepare` referenced non-existent `prepareUnity` instead of sharing service's `this.unityPrep` instance | upheld | Fixed in Spec §1 & §2: service exposes `getUnityPrep()` and passes it in `ctx` so `builtin-prep` and `unity-prep` share one instance |
| intent | minor | Spec §1 used 4-sentence Unity paragraph in `setup.text` instead of the mockup's concise line | upheld | Fixed in Spec §1: matched concise mockup text (`Install the Unity package and set transport to Stdio.`) |
| intent | minor | Mockups showed `Runs on Windows` checked on stdio Unity card | upheld | Clarified in Spec Mockups & §3: `Runs on Windows` remains loopback-HTTP-only (`windowsTarget`) |
| intent | minor | Older machine without `builtin_tools` shows empty catalog until updated | accepted-risk | Recorded in Accepted Risks (version skew is transient and duplicating Unity literals in UI violates IDEA) |
| intent | minor | `keys-only` mode hid catalog with no explanation | upheld | Fixed in Spec §3: added one-line hint explaining built-in and `.mcp.json` tools require a GitHub repository |
| intent | minor | Spec §5 referred to non-existent `prepSeq` and timer map | upheld | Fixed in Spec §3: specified per-item `prepSeqById`, `prepTimersById`, `prepStatusById` and full cleanup rules |
| intent | minor | Empty `builtin_tools` behavior had ambiguous "or" | upheld | Fixed in Spec §3: always show Browse button in readable `tools` mode; show `0 tools` + hint when empty |
| mechanics | blocking | `unity` adapter called non-existent `prepareUnity`, undefined `ctx`, and HTTP 200 setup failures | upheld | Fixed in Spec §1 & §2: explicit `getUnityPrep()` `ctx` contract and HTTP 200 `{ entry: null, command: null, message, fetch }` pass-through |
| mechanics | major | Missing `setBusy(true)` lock during initial `builtin-prep` request | upheld | Fixed in Spec §3 & §6: require busy lock around initial prep and test Save/Add blocking |
| mechanics | major | Name allocator didn't reserve existing folder tool names | upheld | Fixed in Spec §3 & Decision 9: reserve folder tool names alongside `.mcp.json` keys and test collision |
| mechanics | major | Key-status refresh path for folder cards unspecified after unifying list | upheld | Fixed in Spec §3: single `paintActiveTools()` wired in all modes so key refreshes update folder cards without losing unsaved `.mcp.json` drafts |
| mechanics | major | Targeted browser command bypassed `viewer/playwright.config.js` and Firefox | upheld | Fixed in Spec §6: use `npm --prefix viewer run test:browser -- app-project-tools.spec.js` |
| mechanics | minor | Poll contract omitted network error, HTTP >= 400, and missing `fetch` fallback | upheld | Fixed in Spec §3: convert all three to terminal `failed` state |
| mechanics | minor | Per-item prep invalidation on same-project reread and Edit removing match | upheld | Fixed in Spec §3: clear all on `readProject()`, and cancel per-item timer/status on Edit/Remove when no match remains |
| mechanics | minor | `unreachable` read mode missing | upheld | Fixed in Spec §2 & §3: include `builtin_tools` in `unreachable` read; show notice, folder tools, notes, and Keys without MCP/catalog controls |
| mechanics | minor | Phone mockup `.catalog{display:none}` vs toggleable catalog, and `Runs on Windows` on Unity | upheld | Fixed in Spec Mockups, §3 & §6: toggleable at all widths with phone-viewport test; `Runs on Windows` stays loopback-HTTP-only |
| mechanics | minor | Folder-card status omitted Kimi/Pi server warning and `key_missing` suppression of `Working` | upheld | Fixed in Spec §3 & §6: explicitly preserved both rules |
| mechanics | minor | Existing browser test fixture and assertions conflicted with new UI | upheld | Fixed in Spec §6: named fixture (`builtin-prep`), unified selectors, and suffix test updates |
| mechanics | minor | `docs/guide/README.md` index update omitted | upheld | Fixed in Spec §4 & Decision 8: added `docs/guide/README.md` |

### Round 2 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- §1 & §2: Replaced `prepareUnity` with explicit `ctx.getUnityPrep()` sharing `this.unityPrep` across `/v1/project-tools/builtin-prep` and `/v1/project-tools/unity-prep`; preserved HTTP 200 `{ entry: null, command: null, message, fetch }` on setup failure; included `builtin_tools` in `unreachable` mode too.
- §1 & Mockups: Shortened Unity `setup.text` to match mockups; clarified phone catalog toggleability at `<=600px` and loopback-HTTP-only `Runs on Windows`.
- §3: Added `setBusy(true)` lock around initial `builtin-prep`; reserved folder tool names in `allocateBuiltinName`; specified per-item `prepSeqById`/`prepTimersById`/`prepStatusById`, poll failure fallback, and cleanup on `readProject()`/Edit/Remove; wired `paintActiveTools()` across all modes (`tools`, `unreadable`, `keys-only`, `unreachable`) for key-status refreshes; preserved folder server Kimi/Pi warning and `key_missing` suppression of `Working`; removed empty-catalog "or" ambiguity; added `keys-only` one-line hint.
- §4: Added `docs/guide/README.md` update per `CONTRIBUTING.md`.
- §6: Switched browser command to `npm --prefix viewer run test:browser -- app-project-tools.spec.js` and added concrete test/fixture update requirements.
- Accepted Risks: Added transient version-skew risk for older machines lacking `builtin_tools`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `keys-only` one-line hint duplicated `r.notice` and `r.notice` still said "Tools can't be shown" | upheld | Fixed in Spec §2 & §3: updated `r.notice` in `machine/lib/project-tools.js` and dropped the duplicate UI hint |
| intent | minor | UI prep status hardcoded Unity/Windows wording instead of reading machine-supplied status text | upheld | Fixed in Spec §1 & §3: `unity` `prepare` attaches `fetch.message`; UI renders `fetch.message` with generic fallbacks |
| intent | minor | Shortened Unity `setup.text` dropped the wheelchair-specific step to commit the Unity package for every Windows copy | upheld | Fixed in Spec §1: updated `setup.text` to include committing the package for every Windows copy |
| mechanics | blocking | Spec gated editable controls on "readable `.mcp.json`" and omitted `source.state === 'missing'` | upheld | Fixed in Spec §3 & §6: explicitly specified editable `tools` mode as `r.source?.state !== 'unreadable'` (covering both `'ok'` and `'missing'`) and added a browser test from `'missing'` |
| mechanics | blocking | Prepared add only repainted Save before checking `fetch`, leaving non-WSL adds without `fetch` invisible | upheld | Fixed in Spec §3 & §6: always repaint active tools, catalog, and Save bar immediately after adding, whether or not `body.fetch` is present |
| mechanics | minor | Poll handler didn't explicitly re-schedule another poll on repeated `running` replies | upheld | Fixed in Spec §3 & §6: shared `handleFetch(fetchState)` handler schedules the next poll on every `running` reply; added `running -> running -> ready` test |
| mechanics | minor | Open custom form could add a matching draft during in-flight prep, causing a duplicate `unity-2` | upheld | Fixed in Spec §3 & §6: recheck `matchBuiltin` after `await` before allocating/inserting |
| mechanics | minor | Existing folder-only assertions (zero controls in list; empty-folder fixture with MCP servers) need updating alongside selectors | upheld | Fixed in Spec §6: scope zero-controls check to folder-tool cards and test unified empty state with both sources empty |
| mechanics | minor | Missing `node --test machine/test/name-guard.test.js` in targeted validation commands | upheld | Fixed in Spec §6: added `machine/test/name-guard.test.js` |
| mechanics | minor | Save bar placement relative to Keys conflicted between mockups (below Keys) and existing section layout (above Keys) | upheld | Fixed in Spec Mockups & §3: settled Save bar at the bottom of the `Tools` section, above `Keys on this machine` |

### Round 3 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- §1: Added committing the Unity package for every Windows copy to `setup.text`; attached tool-specific `fetch.message` in `unity`'s `prepare` reply so the UI carries no Unity/Windows status strings.
- §2 & §3: Updated `keys-only` `r.notice` wording in `machine/lib/project-tools.js` and removed the duplicate UI hint; clarified editable `tools` mode as `r.source?.state !== 'unreadable'` (explicitly covering both `'ok'` and `'missing'`); settled Save bar at the bottom of `Tools` above `Keys`.
- §3: In `addBuiltin`, recheck `matchBuiltin` after `await` to prevent duplicates from concurrent custom-form edits, always repaint active tools + catalog + Save bar even when `body.fetch` is absent, and route all fetch replies through a shared `handleFetch(fetchState)` handler that re-polls on every `running` reply and renders `fetch.message` generically.
- §6: Added `machine/test/name-guard.test.js`, browser test from `source.state === 'missing'`, `running -> running -> ready` poll test, non-WSL no-`fetch` repaint test, concurrent custom-form dedupe test, and explicit guidance for updating folder-only assertions.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `keys-only` notice used "Built-in" instead of "wheelchair tools" | upheld | Fixed in Spec §2: updated wording to `"Wheelchair and custom tools (saved in .mcp.json)..."` |
| intent | minor | Unity `setup.text` omitted "(once per Windows user)" and per-copy Editor note | upheld | Fixed in Spec §1: added both concisely to `setup.text` |
| intent | minor | Keys-only browser fixture and test assertion still checked the old notice text | upheld | Fixed in Spec §6: required updating keys-only fixture and assertion to the new §2 notice |
| mechanics | minor | Broken entry with `args: ['mcp-for-unity']` and missing `command` would still match Unity | upheld | Fixed in Spec §1, §3 & §6: added `kind: 'stdio'` to `matchBuiltin` requiring non-empty `command` and no `url` |
| mechanics | minor | `keys-only` notice didn't reflect mismatched GitHub fetch/push destinations | upheld | Fixed in Spec §2: notice states `"pull requests need a single matching GitHub fetch and push destination"` |
| mechanics | minor | Page-wide `Ready` locators in Windows-status tests would match twice when catalog is open | upheld | Fixed in Spec §6: scoped `Ready` assertions to `.pt-tools` and checked `.pt-catalog` separately |
| mechanics | minor | Hub pass-through allowlist for `builtin-prep` had no unit test | upheld | Fixed in Spec §6: added hub pass-through test for `POST /project-tools/builtin-prep` in `viewer/test/app-project-tools.test.js` |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Built-in tools registry (`builtin-tools.js`), machine read & `builtin-prep` endpoint, hub pass-through, and backend unit/service tests (Spec §1, §2) | `machine/lib/builtin-tools.js`, `machine/lib/project-tools.js`, `machine/service.js`, `viewer/app/routes.js`, `machine/test/builtin-tools.test.js`, `machine/test/project-tools.test.js`, `machine/test/project-tools-service.test.js`, `viewer/test/app-project-tools.test.js` | standard (gpt / gpt-6.1-terra) | `wc-e40f975e56fb-worker` | `node --test machine/test/builtin-tools.test.js machine/test/unity-prep.test.js machine/test/project-tools.test.js machine/test/project-tools-service.test.js machine/test/name-guard.test.js` && `node --test viewer/test/app-project-tools.test.js viewer/test/app-project-tools-card.test.js` | done |
| T2 | Project Settings unified tools list, built-in catalog UI, responsive styles, and Playwright browser tests (Spec §3) | `viewer/pages/project-tools.js`, `viewer/pages/settings.css`, `viewer/test/app-project-tools.spec.js` | standard (gpt / gpt-6.1-terra) | `wc-e40f975e56fb-worker-3` | `npm --prefix viewer run test:browser -- app-project-tools.spec.js` && `node --test viewer/test/app-project-tools.test.js viewer/test/app-project-tools-card.test.js` | done |
| T3 | Update routers (`viewer/AGENTS.md`, `machine/AGENTS.md`) and user guide (`docs/guide/projects-and-tools.md`, `docs/guide/README.md`, plus script-driven remap of shifted `Source:` lines in `docs/guide/*.md`) (Spec §4) | `viewer/AGENTS.md`, `machine/AGENTS.md`, `docs/guide/` | standard (gpt / gpt-6.1-terra) | `wc-e40f975e56fb-worker-4` | verify every `Source:` line in touched `docs/guide/*.md` matches target code | done |

## Log

- 2026-12-01: IDEA.md confirmed (mode: thorough). MAP.md completed against `3a10d276493a66dbb81f0eee7b4492fb48aaf7f3`.
- 2026-12-01: Q1 answered (`Active list + built-in catalog`). Starting designer for desktop and phone mockups.
- 2026-12-01: Q2 answered (`Save into the project's .mcp.json (like today)`). Waiting for designer mockups.
- 2026-12-01: Mockups agreed (`project-tools-desktop.html`, `project-tools-phone.html`). Designer stopped. Spec finalized and `status` set to `ready-for-review`.
- 2026-12-01: Round 1 triaged (19 findings: 18 upheld, 1 accepted-risk). All fixes applied to Spec; launching Round 2.
- 2026-12-01: Round 2 triaged (10 findings: 10 upheld, including 2 blocking). All fixes applied to Spec; launching Round 3.
- 2026-12-01: Round 3 clean (7 minor findings upheld and resolved; 0 blocking, 0 major). Added Spec Mermaid diagram and set `status: approved`.
- 2026-12-01 — Choice: T1, `machine/lib/builtin-tools.js`: exported a small `prepareTool` helper to exercise static descriptors without adding a test-only registry entry.
- 2026-12-01 — T1 accepted (band: scout): merged `wc-e40f975e56fb-w1` (65 machine tests and 28 viewer tests passed).
- 2026-12-01 — Choice: T2, `viewer/pages/project-tools.js`: unknown catalog match kinds fail closed; failed initial prep with no HTTP status uses the same failure path as HTTP >= 400; `readProject()` resets `catalogOpen = false`.
- 2026-12-01 — Choice: T2, `viewer/test/app-project-tools.spec.js`: one global `afterEach` `unrouteAll` covers every test; screenshot capture is gated by `WHEELCHAIR_SCREENSHOTS`; aborted poll test waits one poll interval to verify polling stopped.
- 2026-12-01 — T2 accepted (band: bigger-scout): merged `wc-e40f975e56fb-w2` (238 browser tests and 27 viewer unit tests passed); applied integration polish for `Added` button busy-lock, optional `setup` link, and duplicate `refreshKeyStatus` paint.
- 2026-12-01 — Choice: T3, `docs/guide/projects-and-tools.md` & `README.md`: added dedicated `How do I add tools that come with wheelchair?` Q&A and index entry.
- 2026-12-01 — Choice: T3, `docs/guide/threads.md`: removed pre-existing redundant blank citation `protocol/app/lead.md:1160` and fixed two other pre-existing blank citations discovered by the remap checker.
- 2026-12-01 — T3 accepted (band: scout): merged `wc-e40f975e56fb-w4` (219/219 `Source:` citations and `README.md` anchors verified).
- 2026-12-01: Wrote `COMPLETION.md`, set `status: verifying`, and launched verification attempt 1.
- 2026-12-01: Verification attempt 1 passed at `39ab60eb4` with 0 gaps and pre-push full run passed (2 Chromium failures confirmed pre-existing on `main`). Set `status: done` and opening pull request.

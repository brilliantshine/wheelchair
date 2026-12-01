---
slug: project-tools-list
status: ready-for-review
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
| 8 | Watch List #2 settled: update `docs/guide/projects-and-tools.md`, `viewer/AGENTS.md`, and `machine/AGENTS.md` in the same change per `CONTRIBUTING.md`. | Required by repo law when user-facing behavior or file ownership changes. | defaulted |

## Spec

### Mockups

- `docs/plans/project-tools-list/artifacts/project-tools-desktop.html` — Project Settings Tools tab (desktop, expanded built-in catalog, unified active tools list, Keys, Save bar), `1100x900`
- `docs/plans/project-tools-list/artifacts/project-tools-phone.html` — Project Settings Tools tab (phone, stacked active tools list, collapsed catalog), `390x844`

### 1. Built-in tools registry (`machine/lib/builtin-tools.js`)

Create `machine/lib/builtin-tools.js` as the single registry for tools that ship with wheelchair. Adding a future built-in tool requires adding one entry here (plus an optional `prepare` function if it needs machine-side setup) with no changes to `viewer/pages/project-tools.js`.

Export:
- `listBuiltinTools()`: returns an array of plain JSON-safe catalog descriptors:
  - `id` (string): stable identifier (e.g. `'unity'`).
  - `name` (string): human-readable title (e.g. `'MCP for Unity'`).
  - `default_server_name` (string): preferred `.mcp.json` server key (e.g. `'unity'`).
  - `description` (string): one-line plain summary.
  - `setup` (`{ text: string, link_label?: string, link_url?: string } | null`): optional setup instructions and documentation link.
  - `prep` (boolean): `true` if adding requires calling `/project-tools/builtin-prep`; `false` if `entry` is ready to add directly.
  - `entry` (object | null): static `.mcp.json` server object when `prep` is `false`; `null` when `prep` builds it.
  - `match` (`{ args_include?: string[], command?: string, url?: string }`): declarative matcher used by the UI to recognize an existing `.mcp.json` entry as this built-in tool.
- `getBuiltinTool(id)`: returns the internal descriptor or `null`.
- `prepareBuiltinTool(id, ctx, input)`:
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
    - `text: 'Add the MCP for Unity package to your Unity project and commit it, so every Windows copy has it. In Unity, open Window > MCP for Unity and set the transport to Stdio (once per Windows user). Each agent opens Unity on its own copy and picks that Editor.'`
    - `link_label: 'MCP for Unity installation'`
    - `link_url: 'https://coplaydev.github.io/unity-mcp/getting-started/install'`
  - `prep: true`
  - `entry: null`
  - `match: { args_include: ['mcp-for-unity'] }`
  - `prepare(ctx, input)`: delegates to `machine/lib/unity-prep.js` (`prepareUnity`). Returns `{ status: 200, body: { entry: res.command ? { command: res.command, args: ['--from', 'mcpforunityserver', 'mcp-for-unity', '--transport', 'stdio'] } : null, command: res.command || null, message: res.message, fetch: res.fetch } }` (preserving `unity-prep`'s error status/message when preparation fails).

### 2. Machine and hub endpoints

- **`machine/lib/project-tools.js`**:
  - Include `builtin_tools: listBuiltinTools()` in the response of `readProjectTools` for both `tools` mode and `keys-only` mode.
- **`machine/service.js`**:
  - Add `POST /v1/project-tools/builtin-prep` behind the same hub auth check as `/v1/project-tools/unity-prep`. Reads `{ id, path, poll }` from the JSON body and delegates to `prepareBuiltinTool(body.id, ctx, { path: body.path, poll: !!body.poll })`.
  - Keep `POST /v1/project-tools/unity-prep` unchanged for backwards compatibility.
- **`viewer/app/routes.js`**:
  - Add `'builtin-prep'` to the `/project-tools/*` pass-through allowlist (`['read', 'save', 'remove-key', 'key-status', 'unity-prep', 'builtin-prep', 'windows-status']`).

### 3. Project Settings UI (`viewer/pages/project-tools.js`, `viewer/pages/settings.css`)

Follow the agreed desktop and phone mockups:

- **Remove one-off Unity UI**:
  - Remove the dedicated **Add MCP for Unity** button, the hardcoded Unity setup paragraph below the buttons, and all Unity-specific literals (`addUnity`, `mcpforunityserver`, `coplaydev.github.io`, `Getting MCP for Unity ready...`) from `viewer/pages/project-tools.js`.
  - Remove the separate `Folder tools` section (`<section class="pt-folder-tools">`).
- **Unified `Tools` section**:
  - Render one `<section class="pt-tools-section">` with heading `Tools` and subtitle `Available to threads in this project`.
  - **Actions bar** (shown in `tools` mode when `r.source?.state !== 'unreadable'`):
    - **Add custom tool** button (`id="pt-add"`, opens the existing custom `.mcp.json` server form).
    - **Browse wheelchair tools** button (`id="pt-browse-builtin"`, `aria-expanded` reflects open state): toggles the built-in catalog panel. Starts collapsed by default. If `state.read.builtin_tools` is empty or absent, still shows the button or disables it cleanly with "No built-in tools" inside the panel when opened.
  - **Built-in catalog panel** (`.pt-catalog`, shown when toggled open in `tools` mode):
    - Header: `Tools from wheelchair` with tool count (`1 tool` / `N tools`).
    - One `.pt-catalog-row` per entry in `state.read.builtin_tools || []`:
      - Title (`item.name`), description (`item.description`), and when `item.setup` is present, `item.setup.text` plus external link (`item.setup.link_label` -> `item.setup.link_url`, `target="_blank" rel="noopener"`).
      - Per-item status line (`role="status"`) when a prep error or status message applies to that item.
      - Action button:
        - If any server in `state.tools` matches `item.match`, render a disabled button (`Added`).
        - Otherwise render an `Add` button (disabled while `state.busy || state.loading`).
    - Matching rule (`matchBuiltin(entry, item)`): matches when `item.match` has at least one condition and all specified conditions hold:
      - `args_include`: `Array.isArray(entry?.args)` and every string in `args_include` is included in `entry.args`.
      - `command`: `entry?.command === item.match.command`.
      - `url`: `entry?.url === item.match.url`.
    - Adding a catalog tool (`addBuiltin(item)`):
      - If `!item.prep`: validate `item.entry` is a plain object, allocate a unique server key starting from `item.default_server_name` (`name`, `name-2`, `name-3`, ...), insert `structuredClone(item.entry)` into `state.tools`, repaint tools and save bar.
      - If `item.prep`: call `POST /project-tools/builtin-prep` with `{ machine, path, id: item.id }`. Guard against stale responses with a per-view sequence counter and `fresh(c)` check. If `!body?.entry`, store `body?.message || ('Could not prepare ' + item.name + '.')` as that tool's status message and repaint. Otherwise allocate a unique server key from `item.default_server_name`, insert `structuredClone(body.entry)` into `state.tools`, repaint tools and save bar, and if `body.fetch` is present, display and poll prep status (`ready` -> `'Ready'`, `failed` -> `"Couldn't fetch it: " + fetchState.reason + '; the first agent will fetch it instead'`, `running` -> `'Getting ' + item.name + ' ready on Windows…'` and poll `/project-tools/builtin-prep` with `{ machine, path, id: item.id, poll: true }` every 3 seconds until terminal or cancelled on project switch/reload/destroy).
  - **Unreadable `.mcp.json` handling**:
    - In `tools` mode with `r.source?.state === 'unreadable'`, render the existing unreadable-file warning and `Start over` box inside the `Tools` section, and still render any folder tools in the unified list below it.
  - **Unified active tools list** (`.pt-tools`):
    - Render any `state.read.folder_tools?.notes` as hint lines.
    - Render folder tool cards (from `state.read.folder_tools?.rows || []`):
      - Header: `row.name`, source chip `.pt-chip.source` (`This project` when `row.source === 'project'`, `Shared` otherwise), kind chip (`row.kind`), and status chip/line (`Working` / warning / `row.reason`).
      - Body: `row.note`, `row.key_lines`, and subtle hint `To add or change a folder tool, ask in a thread.`
    - Render `.mcp.json` server cards (in `tools` mode when readable, from `Object.keys(state.tools)`):
      - Check if the entry matches a built-in catalog item (`findBuiltinForEntry(entry)`).
      - Header:
        - If matched: display `builtin.name` (and if the `.mcp.json` key differs from `builtin.default_server_name`, show the key name in a subtle mono chip so renamed/numbered entries stay clear), source chip `.pt-chip.source` with `Wheelchair`, and type/kind chip.
        - If not matched: display the server key name, source chip `.pt-chip.source` with `This project`, and type/kind chip.
      - Controls: keep existing `Runs on Windows` toggle + status, `Edit`, `Remove`, command/URL/rows, key chips, and warnings.
      - Built-in details: if matched to a built-in, show its live prep status (if any) and its compact `setup.text` + external link inside the card.
    - Empty state (when no folder tools and no `.mcp.json` tools exist):
      - In `tools` mode (readable): `No tools yet. Add a custom tool, browse wheelchair tools, or ask in a thread to make a folder tool.`
      - In `keys-only` mode: `No folder tools yet. Ask in a thread to make one for this project or the shared tools project.`
  - **Preserved sections**:
    - Keep `Waiting to merge`, `Keys on this machine`, `Save` bar, and bottom notes working identically.
  - **Styling (`viewer/pages/settings.css`)**:
    - Add styles for `.pt-catalog`, `.pt-catalog-head`, `.pt-catalog-row`, `.pt-catalog-body`, `.pt-chip.source`, and responsive mobile layout (`@media (max-width: 600px)`) matching the agreed mockups.

### 4. Documentation and routers

- Update `viewer/AGENTS.md` entry for `pages/project-tools.js` to describe the unified tools list and built-in wheelchair tools catalog (replacing "the Add MCP for Unity button").
- Update `machine/AGENTS.md` to add `lib/builtin-tools.js` and mention `/v1/project-tools/builtin-prep`.
- Update `docs/guide/projects-and-tools.md` (`How do I give agents tools?` and any shifted `Source:` line numbers) to mention browsing built-in wheelchair tools alongside project and shared tools in Project Settings.

### 5. Edge cases and boundaries

- **Keys-only mode**: `readProjectTools` still returns `builtin_tools`, but the UI hides `.mcp.json` add/edit/catalog controls since `.mcp.json` cannot be saved via PR without an eligible GitHub origin. Folder tools and Keys continue to work.
- **Duplicate/existing Unity entry**: If `.mcp.json` already has a `unity` entry (from before this change), it automatically matches `unity` via `args_include: ['mcp-for-unity']`, gets the `Wheelchair` badge and setup note on its active card, and shows as `Added` (disabled) in the catalog.
- **Removing an added built-in tool**: Clicking `Remove` on the active card removes it from `state.tools`, cancels any active prep poll for that built-in if no other entry matches it, and re-enables `Add` in the catalog.
- **Switching projects or reloading mid-prep**: Existing sequence counter (`prepSeq`) and timer map clear all pending prep poll timers so stale responses never overwrite another project's UI.
- **Older machine without `builtin_tools`**: `project-tools.js` treats missing `r.builtin_tools` as `[]` without throwing.
- **Launch-time Unity behavior**: `machine/lib/win-prompt.js` and `machine/lib/folder-tools.js` keep working unchanged because built-in MCP for Unity produces the exact same `.mcp.json` entry (`args: ['--from', 'mcpforunityserver', 'mcp-for-unity', '--transport', 'stdio']`).

### 6. Non-goals

- Adding new built-in tools beyond MCP for Unity.
- Changing `.wheelchair/tools/` folder tool discovery, shared tools selection in global Settings, or session-start MCP launch mechanics.
- Migrating existing `.mcp.json` files.

### 7. Validation commands

Targeted unit, service, and browser tests (full suite runs before push via `test-support/full-run.sh`):

- `node --test machine/test/builtin-tools.test.js machine/test/unity-prep.test.js machine/test/project-tools.test.js machine/test/project-tools-service.test.js`
- `node --test viewer/test/app-project-tools.test.js viewer/test/app-project-tools-card.test.js`
- `npx --prefix viewer playwright test viewer/test/app-project-tools.spec.js`

New and updated tests must cover:
1. `machine/test/builtin-tools.test.js`: `listBuiltinTools()` returns Unity with expected metadata/match rule; `prepareBuiltinTool` returns 400 on missing id, 404 on unknown id, delegates `unity` to `unity-prep`, and returns static entries directly for non-prep tools.
2. `machine/test/project-tools.test.js` & `machine/test/project-tools-service.test.js`: `read` includes `builtin_tools` in both `tools` and `keys-only` modes; `POST /v1/project-tools/builtin-prep` validates and dispatches `unity` and rejects unknown ids; `POST /v1/project-tools/unity-prep` continues to work.
3. `viewer/test/app-project-tools.test.js` & `viewer/test/app-project-tools.spec.js`: no standalone "Add MCP for Unity" button or always-visible Unity hint; unified active list renders folder tools (`This project`, `Shared`) and `.mcp.json` tools (`This project`, `Wheelchair`) together; "Browse wheelchair tools" toggles the catalog; adding MCP for Unity calls `/project-tools/builtin-prep`, adds the `unity` entry, polls fetch status, badges it `Wheelchair`, marks it `Added` in the catalog, and removing it re-enables `Add`; keys-only mode shows folder tools and keys without catalog/add buttons.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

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

- 2026-12-01: IDEA.md confirmed (mode: thorough). MAP.md completed against `3a10d276493a66dbb81f0eee7b4492fb48aaf7f3`.
- 2026-12-01: Q1 answered (`Active list + built-in catalog`). Starting designer for desktop and phone mockups.
- 2026-12-01: Q2 answered (`Save into the project's .mcp.json (like today)`). Waiting for designer mockups.
- 2026-12-01: Mockups agreed (`project-tools-desktop.html`, `project-tools-phone.html`). Designer stopped. Spec finalized and `status` set to `ready-for-review`.

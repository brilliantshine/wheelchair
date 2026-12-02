---
slug: project-board
status: done
created: 2026-12-02
---

# Project board and project-lead organization

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all open questions are settled.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Place the board on a new **Board** tab on the Projects page next to **Work** and **Settings**. | Keeps automated pipeline stages on Work untouched and gives triage its own clean space. | user |
| D2 | Organize threads using both priority lanes and topic groups. | Solves both "what to pick up next / cap active work" and "cluster related saved-for-later ideas". | user |
| D3 | Plan mode is `thorough`. | Full feature including mobile polish, multi-repo identity, and project-lead actions in one pass. | user |
| D4 | Persist per-project board data in a dedicated hub state file (`boards.json`) using `state.js` atomic writes and per-file queue, keyed by canonical project identity (`JSON.stringify([machineKey, normalizeProjectPath(projectPath)])`, matching `projectLead.identity`, including `multi:<id>`). | Avoids path-only collisions across machines (unlike `verification` in `settings.json`) and keeps board writes isolated. | defaulted |
| D5 | Board shows only non-archived, non-special threads (active threads + unopened stubs) belonging to the selected project. Archiving hides a thread automatically without deleting its saved board placement (so unarchiving or claiming a handoff keeps its lane and group); opening a user-started stub automatically moves it to Active while keeping its topic group. | Matches how threads behave across the app and preserves organization if a thread returns. | review-round-1 |
| D6 | Switching projects in the Projects sidebar still opens the **Work** tab by default; `?tab=board` in the URL preserves the Board tab on reload or deep link. | Consistent with existing Projects navigation (`viewer/pages/projects.js:115`). | defaulted |
| D7 | Each thread belongs to at most one topic group (or Ungrouped). | Keeps board grouping, card badges, and project-lead move commands simple and unambiguous. | defaulted |
| D8 | Fixed 4 priority lanes: `active` (Active), `up_next` (Up next), `backlog` (Backlog), and `someday` (Someday). Browser-started threads default to `active`, browser-saved stubs default to `backlog`, and any thread can be moved between lanes by the user or project lead. | Gives a predictable structure for both human triage and project-lead actions while separating near-term queue, backlog, and parked ideas. | user |
| D9 | Board defaults to **By priority** (4 priority columns with topic badges on cards and a topic filter strip at the top), with a **By topic** view toggle that switches columns to topic groups + Ungrouped (with priority badges on cards). | Stays compact on desktop and phone even with many topic groups while allowing topic-first scanning in one tap. | user |
| D10 | Show a plain thread count badge on every lane header (including Active) with no soft limit, no threshold highlight, and no per-project limit setting. | Ideal active concurrency varies by user, machine, and AI accounts; keeping a plain count avoids guessing limits. | user |
| D11 | Project lead can read the project's board, create/rename/delete topic groups, move threads between priority lanes and topic groups (including bulk moves), and save new "later" stub ideas directly into a chosen lane and topic group — all only when asked, scoped strictly to its own project. | Lets Collin dump ideas or ask for backlog cleanup directly in the project lead thread. | user |
| D12 | Agreed mockups: `docs/plans/project-board/artifacts/board-desktop.html` (1280×800) and `docs/plans/project-board/artifacts/board-phone.html` (390×844), version at commit `e33e0bb2c` (plain lane counts, no soft limit). | Visual contract for desktop and phone Board tab layouts. | user |
| D13 | Any new thread spun up by an agent — personal assistant or project lead `start`, a lead's `stub` card (`createStub`), or a package coordinator starting a member thread (`packages.js`), as well as an agent opening an unopened stub via `restart` — always starts in `up_next` (Up next), leaving it to the user or project lead to move it as needed. The deliberate exception is project-lead `save-idea`, which saves a "later" stub into the requested `--lane` (defaulting to `backlog` per D11). | Prevents agent-created work from silently piling into Active without user or project-lead triage, while keeping `save-idea` tailored for backlog capture. | user |

## Spec

### Overview

```mermaid
flowchart LR
  UI["Projects Page Board Tab (project-board.js)"] -->|"/wheelchair/api/boards/*"| Routes["Hub HTTP Routes (routes.js)"]
  PL["Project Lead CLI (wc.js project-lead)"] -->|"board, board-group, board-move, save-idea"| PLAct["Project Lead Actions (project-lead-actions.js)"]
  Agents["Agent Lifecycle (assistant-actions, threads, packages)"] -->|"setThreadLane(up_next / active)"| Boards["Board Store (viewer/app/boards.js)"]
  Routes --> Boards
  PLAct -->|"scoped + cleaned"| Boards
  Boards -->|"queued atomicWrite"| Disk["boards.json (hub state dir)"]
  Boards -->|"read-only snapshot + status"| Threads["Thread Records (hub.allThreads / threadSnapshot)"]
```

### Mockups

| File | Screen / state | Size |
|---|---|---|
| `docs/plans/project-board/artifacts/board-desktop.html` | Projects page → Board tab, desktop: 4 priority columns, plain lane counts, By priority / By topic toggle, topic filter strip, `+ New group`, `Manage groups`, card pills & footer actions (`Open →` / `Start →`, `Move ▾`, `Group ▾`) | 1280 × 800 |
| `docs/plans/project-board/artifacts/board-phone.html` | Projects page → Board tab, phone (`<= 600px`): hidden sidebar, project picker, full-width 3-tab strip, compact toolbar with horizontally scrollable filter chips, stacked collapsible lanes (Active expanded by default, others collapsed) | 390 × 844 |

### 1. Board Data Model & Persistence (`viewer/app/boards.js`)

Create `viewer/app/boards.js` as the single hub module owning board persistence, validation, and reads/writes.

- **File path:** `path.join(hub.state.dir, 'boards.json')`.
- **Concurrency & lock order:** Every write runs inside `hub.state.queued(boardsPath, ...)` using `atomicWrite` and `readJson` from `viewer/app/state.js` (same pattern as `settings.js`). If `boards.json` does not exist, treat as `{ version: 1, projects: {} }`. **Lock order:** never acquire `hub.withThread(...)` inside `hub.state.queued(boardsPath, ...)`; thread locks always precede board queue locks.
- **Project resolution (`resolveProject(hub, machine, project)`):**
  1. Require non-empty string `project` (`400 'project is required'`). Default `machine` to `'hub'` if omitted.
  2. Load `registry = await hub.machines()`.
  3. If `multi.isMultiRepoKey(project)`:
     - Look up `group = await settings.getMultiRepoProject(hub, multi.multiRepoId(project))`.
     - If `!group`, throw `appError(404, 'project not found')`.
     - If `!await peers.sameMachine(hub, registry, machine, group.machine)`, throw `appError(400, 'project belongs to another machine')`.
  4. Resolve `identityKey = await projectLead.identity(hub, registry, machine, project)`. If `!identityKey`, throw `appError(404, 'machine not found')`.
  5. Return `{ identityKey, registry, machine, project: multi.isMultiRepoKey(project) ? project : normalizeProjectPath(project) }`.
- **On-disk schema:**
  ```json
  {
    "version": 1,
    "projects": {
      "<identityKey>": {
        "groups": [
          { "id": "<short-id>", "name": "<display name>" }
        ],
        "items": {
          "<threadId>": {
            "lane": "active" | "up_next" | "backlog" | "someday",
            "group": "<groupId>" | null
          }
        }
      }
    }
  }
  ```
- **Constants & validation:**
  - `LANES = ['active', 'up_next', 'backlog', 'someday']`.
  - Group id: 8-byte hex (`crypto.randomBytes(4).toString('hex')`), guaranteed unique within the project.
  - Group name: `typeof name === 'string'`, trimmed, length 1–60, no `\r`, `\n`, or control characters (`[\x00-\x1f\x7f]`). Reserve `'none'` and `'ungrouped'` (case-insensitive) -> `400 'group name is reserved'`. Other invalid names -> `400`.
  - Uniqueness: case-insensitive (`name.toLowerCase()`) within a project. Duplicate on create or rename -> `409` (`'a group with that name already exists'`).
  - Max groups per project: 50. Exceeding on create -> `422` (`'at most 50 groups per project'`).
  - Group lookup helper (`resolveGroup(projectBoard, ref)`): matches exact `id` first, then case-insensitive trimmed `name`. Returns group object or `null`.
- **Exact board item schema (shared by store, HTTP API, browser, and project-lead CLI):**
  ```json
  {
    "id": "<threadId>",
    "title": "<string>",
    "lane": "active | up_next | backlog | someday",
    "group": "<groupId> | null",
    "is_stub": true,
    "package_of": "<coordinatorThreadId> | null",
    "saving_files": false,
    "stage": "<string>",
    "needs_you": false,
    "waiting_on_parent": false,
    "depends_on_parent": false,
    "ready": false,
    "updated_at": "<iso-string>",
    "created_at": "<iso-string>"
  }
  ```
  No extra raw thread fields are spread onto board items.
- **Operations exported by `viewer/app/boards.js`:**
  - `getBoard(hub, { machine, project })`:
    1. Calls `resolveProject(hub, machine, project)`.
    2. Loads `boards.json` (read-only; never writes on GET) and `await hub.allThreads()` (never calls `routes.listThreads`, takes zero thread locks, and never triggers `findSlug` or `hub.save`).
    3. Filters threads to `!t.archived && !special(t)` whose `await projectLead.identity(hub, registry, t.machine, t.project) === identityKey`.
    4. For each matching thread, reads plan status read-only via `views.readStatus(t, { isRemote: await remotePlan.isRemote(hub, t) })` and computes `status = statusMod.resolveThreadStatus(t, planStatus)`. Builds the exact item object above:
       - `id`: `t.id`
       - `title`: `t.title || t.slug || t.id`
       - `is_stub`: `Boolean(t.stub && (!Array.isArray(t.sessions) || t.sessions.length === 0))`
       - `package_of`: `t.package_of || null`
       - `saving_files`: `Boolean(t.saving_files)`
       - `stored = projectBoard.items[t.id]`
       - `lane`: valid `stored?.lane` if in `LANES`, else `(is_stub ? 'backlog' : 'active')`
       - `group`: `stored?.group` if it matches an existing group id in `projectBoard.groups`, else `null`
       - `needs_you`: `Boolean(status.needs_you)`
       - `stage`: `is_stub ? 'Saved for later' : status.needs_you ? 'Needs you' : (status.label || 'Active')`
       - `waiting_on_parent`: `Boolean(t.waiting_on_parent)`
       - `depends_on_parent`: `Boolean(t.depends_on_parent)`
       - `ready`: `Boolean(t.ready)`
       - `updated_at`: `t.updated_at || t.created_at || ''`
       - `created_at`: `t.created_at || ''`
    5. Sorts items newest-updated first (`updated_at` descending, tie-break by `id`).
    6. Returns `{ machine, project: resolved.project, lanes: LANES, groups: projectBoard.groups, items }`.
  - `createGroup(hub, { machine, project, name })`: resolves project, validates name, runs inside `hub.state.queued(boardsPath, ...)` to check limit & uniqueness, appends `{ id, name }`, writes atomically, returns `{ group, groups }`.
  - `renameGroup(hub, { machine, project, groupRef, name })`: resolves project, validates new name, runs inside `hub.state.queued(boardsPath, ...)` to resolve group by id/name (`404 'group not found'`), check uniqueness against other groups, update `group.name`, write atomically, returns `{ group, groups }`.
  - `deleteGroup(hub, { machine, project, groupRef })`: resolves project, runs inside `hub.state.queued(boardsPath, ...)` to resolve group (`404 'group not found'`), remove it from `groups`, set `item.group = null` on any item referencing `group.id`, write atomically, returns `{ ok: true, deleted: group.id, groups }`.
  - `moveItems(hub, { machine, project, moves, allowedIds })`:
    - Resolves project. Validates `moves` is a non-empty array (1–100 entries) and each entry has non-empty `thread`, at least one of `lane` or `group`, and valid `lane` if present (`400`).
    - Outside `boardsPath` queue: checks `allowedIds` if provided (`403 'that thread is in another project; ask your assistant'`), loads each referenced thread record read-only via `hub.threadSnapshot(id)` (`404` if missing — never calls `hub.thread(id)` so legacy-provider migration saves never mutate `updated_at` outside a thread lock), verifies `!t.archived && !special(t)` (`422 'archived or special threads cannot be placed on the board'`), and verifies `projectLead.identity(hub, registry, t.machine, t.project) === identityKey` (`403` / `422 'thread does not belong to this project'`).
    - Inside a single `hub.state.queued(boardsPath, ...)` callback: reads current `boards.json`, validates/resolves every non-null `group` reference against the live `projectBoard.groups` (`null`, `''`, or `'none'` clears group to `null`; else `resolveGroup` or `404 'group not found'`) BEFORE mutating any item, applies all moves atomically (preserving existing `lane` or default lane when `lane` is omitted, and preserving existing valid `group` when `group` is omitted), writes `boards.json`, and returns `{ updated: [{ thread_id, lane, group }, ...] }`.
  - `setThreadLane(hub, thread, lane)`: best-effort helper used by lifecycle hooks (`createThread`, `createStub`, `openStub`, `restartLead`). Validates `lane` is in `LANES`, resolves `identityKey` for `(thread.machine, thread.project)`, and inside `hub.state.queued(boardsPath, ...)` sets `items[thread.id] = { lane, group: existingValidGroupOrNull }`. Swallows errors (logging to stderr) so thread creation or opening never fails due to board metadata.
  - Note: archiving a thread does NOT write to `boards.json` (`getBoard` already filters `!t.archived`), so unarchiving or claiming a handoff preserves prior lane and group placement.

### 2. Thread Lifecycle & Agent-Creation Integration (`viewer/app/threads.js`, `viewer/app/assistant-actions.js`, `viewer/app/packages.js`, `viewer/app/routes.js`)

- **Assigning `up_next` when agent threads are first saved (D13, survives launch failures):**
  - **`viewer/app/threads.js` (`createThread`):** accept internal option `input._initial_lane` (stripped from browser `POST /threads` in `viewer/app/routes.js:887` alongside `_assistant_title`). Immediately after `hub.save(thread)` succeeds and BEFORE `startSession`, if `input._initial_lane` is set, call `await require('./boards.js').setThreadLane(hub, thread, input._initial_lane)`.
  - **`viewer/app/assistant-actions.js` (`action === 'start'`):** pass `_initial_lane: 'up_next'` to `hub.createThread(...)` (covers both personal assistant and project lead `start`, including when `startSession` subsequently fails and returns `{ ok: false, thread: error.savedThread, url }`).
  - **`viewer/app/threads.js` (`createStub`):** immediately after `hub.save(child)` succeeds, call `await require('./boards.js').setThreadLane(hub, child, 'up_next')`. This places both lead `stub` cards and newly created package member stubs (`packages.js:129`) in `up_next` before any launch attempt.
- **Opening an unopened stub (`viewer/app/threads.js`, `viewer/app/packages.js`, `viewer/app/routes.js`):**
  - In `viewer/app/routes.js:1091` (`POST /threads/:id/open`): pass only `{ start_now: body?.start_now }` to `hub.openStub(id, ...)` so internal `_lane` is never exposed to browser callers.
  - In `openStub(hub, id, input = {})` (runs under `hub.withThread`):
    1. Right after `refuseFrozen(hub, thread)`, add `if (thread.archived) throw appError(409, 'this thread is archived');` so a stale Board card cannot start an already-archived stub.
    2. After the `!thread.stub || thread.sessions.length` and `depends_on_parent` (`{ waiting: true }`) guards, and BEFORE `startSession`, call `await require('./boards.js').setThreadLane(hub, thread, input._lane || 'active')`. Running this before `startSession` guarantees that a stub moved to `someday` transitions to `active` (preserving its topic group) even if the first launch fails and is later recovered via `restartLead`.
  - In `viewer/app/packages.js`: pass `{ _lane: 'up_next' }` to `threads.openStub(hub, member.id, { _lane: 'up_next' })` so a coordinator-opened package member stays in `up_next`.
  - In `restartLead(hub, id, by)` (`viewer/app/threads.js`): if `!special(thread) && thread.stub && !thread.sessions.length`, BEFORE `startSession`, call `await require('./boards.js').setThreadLane(hub, thread, (thread.package_of || by === 'assistant') ? 'up_next' : 'active')`.
- **Explicit stub title (`viewer/app/threads.js:createThread`):**
  - When `isStub === true` and `input.title` is explicitly passed alongside `input.message`, prefer `input.title` over `message` when computing `thread.title` (`const named = isStub ? (input.title || message) : ...`), so `save-idea --title "..." --message-file ...` keeps the explicit title while existing browser New thread calls (which omit `title` when `message` is present) behave identically.

### 3. Browser Hub HTTP API (`viewer/app/routes.js`, `viewer/app/API.md`)

Wire `/wheelchair/api/boards` in `viewer/app/routes.js` (behind existing cookie/origin auth in `server.js`, using `GET`, `POST`, `PUT`, `DELETE` so existing JSON body parsing at `routes.js:84` works with no parser changes):

- `GET /wheelchair/api/boards?machine=<m>&project=<p>`
  - Returns `200` with `boards.getBoard(hub, { machine, project })`.
- `POST /wheelchair/api/boards/groups`
  - Body `{ machine, project, name }` -> `201 { group, groups }`.
- `PUT /wheelchair/api/boards/groups/:groupId`
  - Body `{ machine, project, name }` -> `200 { group, groups }`.
- `DELETE /wheelchair/api/boards/groups/:groupId`
  - Accepts `machine` and `project` from query params (`?machine=...&project=...`) or JSON body -> `200 { ok: true, deleted, groups }`.
- `PUT /wheelchair/api/boards/items/:threadId`
  - Body `{ machine, project, lane?, group? }` -> calls `boards.moveItems(hub, { machine, project, moves: [{ thread: threadId, ... }] })` -> `200 { thread_id, lane, group }`.

Document all 5 endpoints in `viewer/app/API.md`.

### 4. Projects Page Board UI (`viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/project-board.js`, `viewer/pages/views.css`)

- **`viewer/pages/projects.html`:**
  - Load `<script src="/wheelchair/assets/pages/project-board.js" defer></script>` before `projects.js`.
  - In `.proj-tabs`, add `<button type="button" role="tab" id="tab-board" aria-controls="panel-board" data-tab="board">Board</button>` between `tab-work` and `tab-settings`.
  - Add `<div id="panel-board" class="proj-board" role="tabpanel" aria-labelledby="tab-board" hidden></div>` between `#panel-work` and `#panel-settings`.
- **`viewer/pages/projects.js`:**
  - URL tab parsing: accept `'work'`, `'board'`, `'settings'` (anything else defaults to `'work'`).
  - `choose(entry)`: switching to a different project still resets `tab = 'work'` (D6).
  - `renderHead(catalog)`: toggle `#panel-board` visibility (`!selection || tab !== 'board'`) alongside `#panel-work` and `#panel-settings`, and mount/update `window.WCProjectBoard` when `selection && tab === 'board'` (and unmount/pause when hidden or selection becomes null). Deleted multi-repo projects continue to use the existing `dropDeletedGroup()` fallback to All projects uniformly across Work, Board, and Settings.
  - Polling: when `selection && tab === 'board'`, refresh the board on the existing `wcPoller` cycle via `window.WCProjectBoard.refresh()` (guarded by request sequence number so stale replies from a previous project/tab are ignored).
- **`viewer/pages/project-board.js`:**
  - Exposes `window.WCProjectBoard` with `{ mount(container, { machine, project }), refresh(), unmount() }`.
  - **Toolbar:**
    - View mode segmented toggle (`By priority` [default] | `By topic`).
    - `+ New group` button (`+ Group` at `<= 600px`) opening a compact inline form (`<input>` + Save + Cancel) that calls `POST /wheelchair/api/boards/groups`.
    - Filter chip strip:
      - In `By priority` mode: `All`, one chip per topic group (`<name> (<count>)`), and `Ungrouped (<count>)`. Clicking a chip filters displayed cards across all lanes; if a selected group is deleted, reset filter to `All`.
      - In `By topic` mode: `All`, `Active (<count>)`, `Up next (<count>)`, `Backlog (<count>)`, `Someday (<count>)`.
      - `Manage groups` button toggles an inline group-management panel listing each group with an inline Rename input/save (`PUT /wheelchair/api/boards/groups/:groupId`) and Delete button (`DELETE /wheelchair/api/boards/groups/:groupId`) with inline error reporting.
  - **By priority view:**
    - Desktop (`> 600px`): 4-column grid (`Active`, `Up next`, `Backlog`, `Someday`), each showing lane title and plain thread count badge (`n`). Lanes render all matching cards without truncation (the mockup's `+ 4 more threads` line is illustrative placeholder copy only).
    - Phone (`<= 600px`): stacked collapsible lane sections with chevron toggle button on each lane header; `Active` starts expanded, `Up next`, `Backlog`, and `Someday` start collapsed; user's expand/collapse choices persist across polls for the current project.
  - **By topic view:**
    - One column (desktop, responsive multi-column grid with `minmax(240px, 1fr)`) / collapsible section (phone, first non-empty group expanded) per topic group in saved order, followed by `Ungrouped`.
  - **Cards:**
    - Title (`item.title`) and status/category pills:
      - Status pill: `Needs you` (warn/amber pill) if `item.needs_you`, `Saved for later` if `item.is_stub`, otherwise stage pill (`Building` in blue pill, other stages in muted pill).
      - Cross-dimension pill: topic group name (or `Ungrouped`) in `By priority` view; priority lane label in `By topic` view.
    - Footer:
      - Primary link/action on the left:
        - Started thread, package member stub, OR stub still uploading attachments (`!item.is_stub || item.package_of || item.saving_files`): `<a href="/wheelchair/app/thread?id=...">Open →</a>` (preserves New thread uploads in progress and keeps thread-page recovery for interrupted uploads).
        - Ordinary unopened stub (`item.is_stub && !item.package_of && !item.saving_files`): `<button type="button" class="board-start">Start →</button>` that calls `POST /wheelchair/api/threads/:id/open`; navigates to `/wheelchair/app/thread?id=...` on success (including `{ waiting: true }`), or shows inline error on failure.
      - Move & Group controls on the right (matching mockups' `Move ▾` and `Group ▾`): accessible `<select>` controls styled as compact button-like dropdowns (`aria-label="Move <title> to lane"` and `aria-label="Set group for <title>"`) calling `PUT /wheelchair/api/boards/items/:threadId` and refreshing immediately on success, or showing an inline error banner on failure.
  - **Empty & scroll containment states:**
    - Empty lane shows a subtle muted placeholder (`No threads`).
    - Empty project (zero non-archived threads) shows `No threads in this project yet.`
    - Zero horizontal document overflow (`document.documentElement.scrollWidth <= window.innerWidth`) at both desktop (`1280×800`) and phone (`390×844`); filter strip scrolls horizontally inside itself on phone (`overflow-x: auto`).
  - **Preserving drafts across polls:** while the inline `+ New group` or `Manage groups` rename input is focused or has unsaved text, skip replacing that form DOM during background polls.
- **`viewer/pages/views.css`:**
  - Add `.proj-board` styles using existing theme CSS variables from `app.css`/`views.css` so both dark and light themes render with proper contrast, matching the agreed mockups' layout and spacing.

### 5. Project Lead & Assistant Actions, CLI & Protocols (`viewer/app/wc.js`, `viewer/app/project-lead-actions.js`, `protocol/app/project-lead.md`, `protocol/app/assistant.md`)

- **Allowlist & CLI (`viewer/app/wc.js`):**
  - Add `'board'`, `'board-group'`, `'board-move'`, `'save-idea'` to the `projectLead` allowlist in `assistantRequest`.
  - Retry on hub unavailable (`postSessionWithRetry`) for `'board'` (read-only); no auto-retry for `'board-group'`, `'board-move'`, `'save-idea'` (writes).
  - CLI parsing:
    - `wc.js project-lead board` -> `{ action: 'board' }`
    - `wc.js project-lead board-group create --name <name>` -> `{ action: 'board-group', op: 'create', name }`
    - `wc.js project-lead board-group rename <group> --name <name>` -> `{ action: 'board-group', op: 'rename', group, name }`
    - `wc.js project-lead board-group delete <group>` -> `{ action: 'board-group', op: 'delete', group }`
    - `wc.js project-lead board-move <thread> [--lane <lane>] [--group <group|none>]` -> `{ action: 'board-move', moves: [{ thread, ...(lane !== undefined ? { lane } : {}), ...(group !== undefined ? { group: group === 'none' ? null : group } : {}) }] }` (errors if neither `--lane` nor `--group` given)
    - `wc.js project-lead board-move --file <json-file>` -> reads JSON `{ moves: [...] }`, validates array, sends `{ action: 'board-move', moves }`
    - `wc.js project-lead save-idea --message-file <f> [--title <t>] [--lane <lane>] [--group <group>]` -> `{ action: 'save-idea', message, ...(title !== undefined ? { title } : {}), ...(lane !== undefined ? { lane } : {}), ...(group !== undefined ? { group } : {}) }`
- **Hub dispatch (`viewer/app/project-lead-actions.js`):**
  - Authorization stays identical: live lead of an enabled project-lead thread, multi-repo not deleted, scoped strictly to `source.machine` + `source.project` (`key` and `allowed`).
  - **Isolation helpers (`cleanGroups`, `cleanItems`):**
    - `cleanGroups`: maps each group to `{ id: g.id, name: clean(g.name) ?? '[redacted]' }` so user-authored group names containing outside project paths/URLs never leak while remaining addressable by `id`.
    - `cleanItems`: maps each board item through `clean`, restoring `title: clean(item.title) ?? '[redacted]'` and `package_of: item.package_of && allowed.has(item.package_of) ? item.package_of : null` so every item preserves the exact declared schema without leaking outside paths/URLs or out-of-scope coordinator IDs.
  - `board`: calls `boards.getBoard(hub, { machine: source.machine, project: source.project })`, applies `cleanGroups` to `groups` and `cleanItems` to `items`, returns `{ ok: true, ...result }`.
  - `board-group`: dispatches `create`, `rename`, or `delete` on `boards.js` using `{ machine: source.machine, project: source.project }`, applies `cleanGroups` to returned `group`/`groups`, returns `{ ok: true, ...result }`.
  - `board-move`: calls `boards.moveItems(hub, { machine: source.machine, project: source.project, moves: input.moves, allowedIds: allowed })`, returns `{ ok: true, updated }`.
  - `save-idea`:
    1. Validates `input.message` is a non-empty string (`400 'message is required'`).
    2. Pre-validates `lane` (default `'backlog'`; must be in `LANES`) and `group` (if provided and non-null, must resolve in the project's current board groups; `404 'group not found'`) BEFORE creating the stub so a bad lane/group never leaves an orphan stub behind.
    3. Creates the unopened stub via `hub.createThread({ project: source.project, machine: source.machine, stub: true, message: input.message.trim(), ...(input.title ? { title: input.title } : {}) })`.
    4. Persists its board placement via `boards.moveItems(hub, { machine: source.machine, project: source.project, moves: [{ thread: thread.id, lane, group: resolvedGroupId }] })`. If `moveItems` fails after `createThread` succeeded (e.g., the group was deleted concurrently), return `{ ok: false, error: err.message, thread: thread.id, url: '/wheelchair/app/thread?id=' + thread.id }` (matching `assistant-actions.js:73-74`) so the project lead knows the stub was saved and does not duplicate it.
    5. Returns `{ ok: true, thread: thread.id, url: '/wheelchair/app/thread?id=' + thread.id, lane, group: resolvedGroupId }`.
- **Protocols (`protocol/app/project-lead.md`, `protocol/app/assistant.md`):**
  - `protocol/app/project-lead.md`: add `board`, `board-group`, `board-move`, and `save-idea` to the Actions table with exact syntax and return shapes. Note in **Talking and acting** that the project lead may inspect and organize its project's board and save "later" ideas when asked, must never reorganize unprompted or touch another project, must inspect the Board before retrying `save-idea` after `hub unavailable` so it does not save a duplicate, and note on `start` that newly started threads land in `up_next`.
  - `protocol/app/assistant.md`: note on the `start` Actions row that newly started threads land in `up_next` on the project's Board.

### 6. Routers & User Guide

- Update `viewer/AGENTS.md` to add `app/boards.js` and `pages/project-board.js` to the file/role table.
- Update `docs/guide/projects-and-tools.md` ("What can I see on the Projects page?" — mention the **Board** tab with priority lanes, topic groups, and agent-created threads starting in Up next, plus update `Source:` lines).
- Update `docs/guide/assistant-and-project-lead.md` ("What can a project lead do?" — mention organizing the project's Board and saving "later" ideas when asked, plus update `Source:` lines).
- Update `docs/guide/README.md` to reflect the new Board and project-lead organization capabilities (`CONTRIBUTING.md`).
- Check and refresh shifted `Source:` line numbers across every guide page whose cited lines move due to any file edited in this change (`projects.html`, `projects.js`, `threads.js`, `routes.js`, `packages.js`, etc., including `docs/guide/settings.md`, `docs/guide/stubs.md`, `docs/guide/threads.md`, `docs/guide/handoffs.md`).
- Add `'app-project-board.spec.js'` to `viewer/test/firefox-specs.js` (covers phone layout and horizontal scroll containment).

### Non-Goals

- Changing the automatic stage columns on the **Work** tab.
- Cross-project board under **All projects**.
- Active-thread soft limits, amber warnings, or per-project limit settings.
- Hard-blocking new threads based on active count.
- Reorganizing the main Threads sidebar around board lanes or groups.
- Letting the project lead reorganize unprompted.

### Validation Commands

Targeted tests covering every Spec area (whole-suite / full-run runs before push):

1. Board store, HTTP API, lifecycle & agent-creation hooks (`up_next`), package opening/recovery, project-lead board actions, CLI parsing, protocol rules, and name guard:
   ```bash
   node --test viewer/test/project-board.test.js viewer/test/project-lead.test.js viewer/test/app-packages.test.js viewer/test/wc-cli.test.js viewer/test/protocol-rules.test.js machine/test/name-guard.test.js
   ```
2. Browser specs (Chromium + Firefox via `viewer/playwright.config.js`: Board tab desktop & phone layout, horizontal scroll containment, Needs you badge, lane/group CRUD, By priority / By topic views, opening stubs, package-part & `saving_files` stubs, Projects Work/Settings regression, project-lead UI):
   ```bash
   npm --prefix viewer run test:browser -- app-project-board.spec.js app-views.spec.js app-project-lead.spec.js
   ```
3. Rendered protocol check (`CONTRIBUTING.md`): inspect the updated `protocol/app/project-lead.md` and `protocol/app/assistant.md` table formatting and wording cleanly before finishing.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Hub crash in the sub-second window between saving a thread/stub transition (`openStub`, `restartLead`, `createStub`, `start`, or `save-idea`) and writing `boards.json` can leave a thread in its prior/default lane until moved. | Rare path (`realism.md`): requires a process crash inside a millisecond window between two consecutive local writes; user or project lead can move the card in one click, and browser-created stubs without an explicit board item automatically default to `active` once opened. | Round 1 |
| A 60-character unbroken topic group name (no spaces) overflows the `.board-lane-head` row on a 390 px phone viewport and clips the lane count. | Rare path (`realism.md`): ordinary multi-word topic group names wrap normally; a 60-character unbroken token without spaces does not occur in normal use. | Repair verify 1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `t.status?.needs_user` does not exist; `status.js:78,101` returns `needs_you`. | upheld | Switched Spec §1 & §4 to `status.needs_you` / `item.needs_you` and added Needs you badge test coverage. |
| intent | minor | Desktop mockup has `+ 4 more threads` hint; Spec did not specify truncation behavior. | upheld | Clarified in Spec §4 that lanes render all matching cards without truncation (mockup hint is placeholder copy only). |
| intent | minor | `onThreadArchived` deletes board entry unnecessarily because `getBoard` already filters `!t.archived`, and handoff claim unarchives (`handoff-ops.js:114`). | upheld | Cut `onThreadArchived` completely from Spec §1 & §2 and updated D5. |
| intent | minor | Optional suggestion to fold `save-idea` into `start --later`. | declined | Keeping `save-idea` separate from `start` prevents accidentally spinning up a live session when saving a later idea, especially with D13 (`start` launches a live lead in `up_next`). |
| mechanics | blocking | `PATCH` body is not parsed by `routes.js:84` (only `POST`, `PUT`, `DELETE`). | upheld | Changed group rename endpoint to `PUT /wheelchair/api/boards/groups/:groupId`. |
| mechanics | blocking | `status.needs_user` vs `status.needs_you` suppresses Needs you badge. | upheld | Fixed with intent finding #1 (`needs_you`). |
| mechanics | blocking | `npx --prefix viewer playwright test ...` misses `viewer/playwright.config.js` and Firefox. | upheld | Replaced command #2 with `npm --prefix viewer run test:browser -- app-project-board.spec.js app-views.spec.js app-project-lead.spec.js`. |
| mechanics | major | `save-idea` publishes stub before placement; concurrent group delete or crash leaves stub with wrong placement and unclear retry behavior. | upheld | Added `ok: false, error, thread, url` return when `moveItems` fails after `createThread` succeeds (matching `assistant-actions.js:73-74`); crash between consecutive writes recorded as rare path in Accepted Risks. |
| mechanics | major | `moveItems` must resolve/validate groups inside `hub.state.queued(boardsPath, ...)` and define lock order with lifecycle hooks. | upheld | Moved group resolution/validation inside the single `boardsPath` queue callback, removed `onThreadArchived`, and stated strict lock order (`withThread` before `boardsPath` queue, never reverse). |
| mechanics | major | Open/archive hooks run after thread transition; define error handling and crash recovery. | upheld | Removed `onThreadArchived`, specified `setThreadLane` as best-effort (logs/swallows errors so opening/creating never fails), and recorded crash-between-writes in Accepted Risks. |
| mechanics | major | `restartLead` can start an unopened stub without calling `openStub`. | upheld | Added `wasUnopenedStub` check in `restartLead` (`threads.js`) to call `setThreadLane(hub, thread, 'active')` after `startSession` succeeds, alongside `openStub`. |
| mechanics | major | Project-lead `board` and `board-group` responses did not run `clean` on `groups`. | upheld | Added `cleanGroups` helper in Spec §5 replacing redacted names with `'[redacted]'` while preserving `id`. |
| mechanics | major | `getBoard` calling `routes.listThreads` locks and can mutate unrelated projects' threads. | upheld | Replaced `routes.listThreads` in `getBoard` with `hub.allThreads()` filtered to the project first, then read-only `views.readStatus` + `statusMod.resolveThreadStatus` (zero locks, zero writes). |
| mechanics | major | `multi:<id>` board did not validate owning machine or deleted multi-repo project response. | upheld | Added `resolveProject` validation (`getMultiRepoProject` -> 404, `sameMachine` -> 400) and UI 404 state in Spec §1 & §4. |
| mechanics | minor | Package member stubs return 409 on `POST /threads/:id/open` (`routes.js:1090`). | upheld | Included `package_of` on board items; UI renders `Open →` instead of `Start →` for package member stubs. |
| mechanics | minor | Exact board item schema was underspecified (`title`, `id`, no extra spread fields). | upheld | Defined exact board item JSON schema in Spec §1. |
| mechanics | minor | Group names `none` and `Ungrouped` collide with `--group none` and built-in label. | upheld | Reserved `'none'` and `'ungrouped'` (case-insensitive, 400) in Spec §1. |
| mechanics | minor | `docs/guide/README.md` must be updated (`CONTRIBUTING.md:43`) and `docs/guide/settings.md:15` line citations shift. | upheld | Made `docs/guide/README.md` update mandatory and added `docs/guide/settings.md` `Source:` line updates in Spec §6. |
| mechanics | minor | Validation omitted `machine/test/name-guard.test.js` and rendered check of `protocol/app/project-lead.md`. | upheld | Added `machine/test/name-guard.test.js` to command #1 and rendered check #3 in Validation Commands. |

### Round 2 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes

**Changed since Round 1:**
- Added D13 (`user`): agent-created threads (assistant/project-lead `start`, lead `stub` cards via `createStub`, and package coordinator member threads via `packages.js`) always start in `up_next`, via `boards.setThreadLane` and `openStub(..., { lane: 'up_next' })`.
- Replaced `PATCH` with `PUT /wheelchair/api/boards/groups/:groupId`; fixed `needs_user` -> `needs_you`; defined exact board item schema (including `id`, `title`, `package_of`, `needs_you`); reserved `'none'` and `'ungrouped'` group names.
- Made `getBoard` read-only without `routes.listThreads` (filters `hub.allThreads()` to project first, uses `views.readStatus` + `resolveThreadStatus`).
- Added `resolveProject` `multi:<id>` existence (`404`) and owning-machine (`400`) validation, plus UI `404` state and `Open →` for package member stubs.
- Cut `onThreadArchived` completely; moved `moveItems` group validation inside `boardsPath` queue with explicit lock order (`withThread` before `boardsPath`); handled `restartLead` on unopened stubs; added `cleanGroups` (`[redacted]`) for project-lead isolation and `save-idea` saved-stub error response.
- Fixed browser validation command (`npm --prefix viewer run test:browser -- ...`), added `machine/test/name-guard.test.js`, rendered `protocol/app/project-lead.md` check, and `docs/guide/README.md` + `docs/guide/settings.md` `Source:` updates.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `assistant-actions.js` `start` catch branch (`error.savedThread`) skipped `setThreadLane(..., 'up_next')`. | upheld | Moved `setThreadLane` into `createThread` right after `hub.save(thread)` via internal `_initial_lane` (stripped from browser `POST /threads`). |
| intent | minor | `restartLead(hub, id, 'assistant')` on an unopened stub landed in `active` instead of `up_next`. | upheld | Updated `restartLead` in Spec §2 to use `(thread.package_of || by === 'assistant') ? 'up_next' : 'active'`. |
| intent | minor | `protocol/app/assistant.md` `start` row was not updated to note `up_next`. | upheld | Added `protocol/app/assistant.md` update to Spec §5 and rendered check #3. |
| mechanics | blocking | D13 `up_next` hooks ran only after `startSession`, so failed `start` or package member launch left thread in `active`. | upheld | Moved `setThreadLane(..., 'up_next')` to run immediately after `hub.save` (before `startSession`) in `createThread` (via `_initial_lane`) and `createStub` (covers package members too). |
| mechanics | major | Ordinary stub moved to `someday` stayed there if first `openStub` failed after recording a session and user then restarted. | upheld | Moved `setThreadLane` in `openStub` (and `restartLead`) to run after guard checks and BEFORE `startSession`. |
| mechanics | major | `openStub` did not reject `thread.archived`, allowing a stale Board card to start an archived stub. | upheld | Added `if (thread.archived) throw appError(409, 'this thread is archived')` inside locked `openStub` in Spec §2. |
| mechanics | major | Board offered `Start →` on stubs still uploading attachments (`saving_files === true`). | upheld | Added `saving_files` to board item schema; UI renders `Open →` instead of `Start →` when `saving_files` is true. |
| mechanics | minor | Custom deleted multi-repo UI message conflicted with `projects.js:483` `dropDeletedGroup()` fallback to All projects. | upheld | Removed custom deleted-project UI state in Spec §4; kept uniform `dropDeletedGroup()` fallback while preserving `404` on the API. |
| mechanics | minor | `clean` on project-lead board items dropped `title` if it matched an outside project path/URL. | upheld | Added `cleanItems` helper in Spec §5 with `title: clean(item.title) ?? '[redacted]'`. |
| mechanics | minor | Validation omitted `viewer/test/app-packages.test.js` (mapped to `packages.js` in `test-map.json:2`). | upheld | Added `viewer/test/app-packages.test.js` to validation command #1. |
| mechanics | minor | `threads.js` edits shift `Source:` citations in `docs/guide/stubs.md` and `docs/guide/threads.md`. | upheld | Added `docs/guide/stubs.md` and `docs/guide/threads.md` (and any other shifted guide citations) to Spec §6. |

### Round 3 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes

**Changed since Round 2:**
- Moved `setThreadLane` to run immediately after `hub.save` (before `startSession`) in `createThread` (via internal `_initial_lane`, stripped from browser `POST /threads`), `createStub`, `openStub` (after guards), and `restartLead` (for unopened stubs, using `up_next` when `package_of` or `by === 'assistant'`).
- Added `if (thread.archived) throw appError(409, 'this thread is archived')` in locked `openStub`.
- Added `saving_files` to board item schema and rendered `Open →` instead of `Start →` when `item.saving_files` is true.
- Removed custom deleted multi-repo Board UI state (relying on `projects.js` `dropDeletedGroup()` fallback to All projects).
- Added `cleanItems` `'[redacted]'` title fallback for project-lead `board`, updated `protocol/app/assistant.md` (`start` row), added `viewer/test/app-packages.test.js` to command #1, and added `docs/guide/stubs.md` / `docs/guide/threads.md` `Source:` updates.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | D13 wording says "always starts in `up_next`" while `save-idea` defaults to `backlog`. | upheld | Clarified in D13 that `save-idea` is the deliberate exception (saves to requested `--lane`, defaulting to `backlog` per D11). |
| mechanics | major | `cleanItems` drops `package_of` when a handed-off package member's coordinator is outside `allowed` instead of returning `null`. | downgraded | Downgraded to `minor`: `clean` already prevents any outside-project ID leak; omitting `package_of` instead of returning `null` loses no user work/decisions and blocks no worker. Fixed in Spec §5 (`cleanItems` returns `package_of: null` when coordinator is outside `allowed`). |
| mechanics | minor | Browser `POST /threads/:id/open` forwarded whole `body` to `openStub`, exposing `lane` override. | upheld | Renamed to internal `_lane` and updated `routes.js:1091` in Spec §2 to forward only `{ start_now: body?.start_now }`. |
| mechanics | minor | `moveItems` did not specify `hub.threadSnapshot(id)` instead of `hub.thread(id)`. | upheld | Specified `hub.threadSnapshot(id)` in Spec §1 `moveItems`. |
| mechanics | minor | `protocol/app/project-lead.md` did not tell lead to check the Board before retrying `save-idea` after `hub unavailable`. | upheld | Added retry guidance for `save-idea` in Spec §5 (`protocol/app/project-lead.md`). |
| mechanics | minor | Guide citation refresh listed only `projects.html`, `projects.js`, and `threads.js`, omitting `routes.js` and `packages.js`. | upheld | Broadened Spec §6 to check and refresh shifted `Source:` lines for every edited source file (including `docs/guide/threads.md` and `docs/guide/handoffs.md`). |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Board store, lifecycle hooks, HTTP API & tests (`tricky`) | `viewer/app/boards.js`, `viewer/app/threads.js`, `viewer/app/assistant-actions.js`, `viewer/app/packages.js`, `viewer/app/routes.js`, `viewer/app/API.md`, `viewer/test/project-board.test.js`, `viewer/test/app-packages.test.js` | standard / gpt-6.1-terra | `wc-024ed60a6ff8-worker` | `node --test viewer/test/project-board.test.js viewer/test/app-packages.test.js viewer/test/project-lead.test.js viewer/test/app-new-stub.test.js` | done |
| T2 | Project-lead board actions, CLI, protocols & tests | `viewer/app/wc.js`, `viewer/app/project-lead-actions.js`, `protocol/app/project-lead.md`, `protocol/app/assistant.md`, `viewer/test/project-lead.test.js`, `viewer/test/wc-cli.test.js` | standard / gpt-6.1-terra | `wc-024ed60a6ff8-worker-2` | `node --test viewer/test/project-lead.test.js viewer/test/wc-cli.test.js viewer/test/protocol-rules.test.js machine/test/name-guard.test.js` | done |
| T3 | Projects page Board tab UI, Firefox list & Playwright spec | `viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/project-board.js`, `viewer/pages/views.css`, `viewer/test/app-project-board.spec.js`, `viewer/test/firefox-specs.js` | standard / gpt-6.1-terra | `wc-024ed60a6ff8-worker-4` | `npm --prefix viewer run test:browser -- app-project-board.spec.js app-views.spec.js app-project-lead.spec.js` | done |
| T4 | Router & user guide updates with Source line remap | `viewer/AGENTS.md`, `docs/guide/projects-and-tools.md`, `docs/guide/assistant-and-project-lead.md`, `docs/guide/README.md`, shifted `docs/guide/*.md` | standard / gpt-6.1-terra | `wc-024ed60a6ff8-worker-5` | `node --test viewer/test/protocol-rules.test.js` + script-verified `Source:` citations | done |

## Log

- 2026-12-02: IDEA.md confirmed. Checked `session leads`: zero active overlapping threads. Started designer session (`design-1`) alongside Q1.
- 2026-12-02: All design decisions (D8–D12) and mockups agreed. Designer stopped. Checked `session leads` before review: zero active overlapping threads. Wrote full Spec and set `status: ready-for-review`.
- 2026-12-02: Round 1 review completed (19 findings: 18 upheld, 1 declined). Added D13 (`user`: agent-created threads start in `up_next`). Updated Spec and committed for Round 2.
- 2026-12-02: Round 2 review completed (11 findings: all 11 upheld). Updated Spec and committed for Round 3.
- 2026-12-02: Round 3 clean (5 minor upheld, 1 major downgraded to minor and fixed). Added Spec Mermaid diagram, ran Ready check (hub + machine service reachable, Claude/GPT/Gemini live, Codex preflight token fresh 26h), set `status: approved`.
- 2026-12-02 — T1 accepted (band: self): board store (`boards.js`), thread lifecycle & agent `up_next` hooks (`threads.js`, `assistant-actions.js`, `packages.js`), HTTP routes (`routes.js`, `API.md`), and tests (88/88 passing). Dispatched T2 and T3 in parallel.
- 2026-12-02 — T2 accepted (band: scout): project-lead board actions (`project-lead-actions.js`), CLI parsing & retry policy (`wc.js`), protocol updates (`project-lead.md`, `assistant.md`), and tests (102/102 passing).
- 2026-12-02 — T3 attempt 1 sent back (band: bigger-scout): desktop `Move`/`Group` selects clipped (`app.css` padding + fixed `62px` width), draft preservation blocked `Cancel`/form toggles, Playwright spec mocked `/boards` instead of testing real backend, and `/tmp` screenshot tests were left in the spec. Rewrote brief and dispatched `T3-2` (`wc-024ed60a6ff8-worker-4`).
- 2026-12-02 — Choice: T3, `project-board.js`: selects display an action label (`Move ▾` / `Group ▾`) until opened, with a `✓` marker on the currently assigned option, using `appearance: none` and compact widths (`views.css`).
- 2026-12-02 — Choice: T3, `project-board.js`: `mount()` resets local UI state (`mode`, `filter`, `expanded`, `creating`, `managing`, `error`); background polls protect `.board-create` and `.board-manage-panel` as whole forms; monotonic `seq` counter guards stale responses; phone lane collapse toggles on the chevron button.
- 2026-12-02 — T3 accepted (band: bigger-scout): Projects page Board tab (`projects.html`, `projects.js`, `project-board.js`, `views.css`), Firefox list (`firefox-specs.js`), and real-hub Playwright spec (`app-project-board.spec.js`, 132 passed / 28 skipped across Chromium & Firefox); desktop and phone screenshots posted with mockups. Dispatched T4 (`wc-024ed60a6ff8-worker-5`).
- 2026-12-02 — Choice: T4, `docs/guide/assistant-and-project-lead.md`: used the implemented `wc.js project-lead` command spelling.
- 2026-12-02 — Choice: T4, `docs/guide/projects-and-tools.md`: noted that package and saving-file stubs use `Open →` matching the implemented control.
- 2026-12-02 — T4 accepted (band: scout): updated `viewer/AGENTS.md`, `docs/guide/projects-and-tools.md`, `docs/guide/assistant-and-project-lead.md`, `docs/guide/README.md`, and script-remapped all shifted `Source:` citations across `docs/guide/*.md` (805 citations checked, 0 invalid; `protocol-rules.test.js` 56/56 pass). Set `status: verifying`, wrote `COMPLETION.md`, and starting cross-family verifier (attempt 1).
- 2026-12-02 — R1-1 accepted (band: scout): fixed `project-lead-actions.js:91-92` `board-move` return shape to `{ ok: true, updated: [...] }` and added response assertions in `project-lead.test.js:622-633` (41/41 pass). Starting verifier attempt 2.
- 2026-12-02 — Build verified (attempt 2, `claude-opus-5-5`) and pre-push full run passed on `f958a746a`. Sub-lead stopped; set `status: done`.

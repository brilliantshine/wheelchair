---
slug: project-board
status: ready-for-review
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
| D5 | Board shows only non-archived, non-special threads (active threads + unopened stubs) belonging to the selected project. Archiving a thread removes it from the board; opening an unopened stub automatically moves it to Active while keeping its topic group. | Matches how threads behave across the app and keeps active work accurate without manual cleanup. | defaulted |
| D6 | Switching projects in the Projects sidebar still opens the **Work** tab by default; `?tab=board` in the URL preserves the Board tab on reload or deep link. | Consistent with existing Projects navigation (`viewer/pages/projects.js:115`). | defaulted |
| D7 | Each thread belongs to at most one topic group (or Ungrouped). | Keeps board grouping, card badges, and project-lead move commands simple and unambiguous. | defaulted |
| D8 | Fixed 4 priority lanes: `active` (Active), `up_next` (Up next), `backlog` (Backlog), and `someday` (Someday). Started non-archived threads default to `active`, unopened saved-for-later stubs default to `backlog`, and any thread can be moved between lanes by the user or project lead. | Gives a predictable structure for both human triage and project-lead actions while separating near-term queue, backlog, and parked ideas. | user |
| D9 | Board defaults to **By priority** (4 priority columns with topic badges on cards and a topic filter strip at the top), with a **By topic** view toggle that switches columns to topic groups + Ungrouped (with priority badges on cards). | Stays compact on desktop and phone even with many topic groups while allowing topic-first scanning in one tap. | user |
| D10 | Show a plain thread count badge on every lane header (including Active) with no soft limit, no threshold highlight, and no per-project limit setting. | Ideal active concurrency varies by user, machine, and AI accounts; keeping a plain count avoids guessing limits. | user |
| D11 | Project lead can read the project's board, create/rename/delete topic groups, move threads between priority lanes and topic groups (including bulk moves), and save new "later" stub ideas directly into a chosen lane and topic group — all only when asked, scoped strictly to its own project. | Lets Collin dump ideas or ask for backlog cleanup directly in the project lead thread. | user |
| D12 | Agreed mockups: `docs/plans/project-board/artifacts/board-desktop.html` (1280×800) and `docs/plans/project-board/artifacts/board-phone.html` (390×844), version at commit `e33e0bb2c` (plain lane counts, no soft limit). | Visual contract for desktop and phone Board tab layouts. | user |

## Spec

### Mockups

| File | Screen / state | Size |
|---|---|---|
| `docs/plans/project-board/artifacts/board-desktop.html` | Projects page → Board tab, desktop: 4 priority columns, plain lane counts, By priority / By topic toggle, topic filter strip, `+ New group`, `Manage groups`, card pills & footer actions (`Open →` / `Start →`, `Move ▾`, `Group ▾`) | 1280 × 800 |
| `docs/plans/project-board/artifacts/board-phone.html` | Projects page → Board tab, phone (`<= 600px`): hidden sidebar, project picker, full-width 3-tab strip, compact toolbar with horizontally scrollable filter chips, stacked collapsible lanes (Active expanded by default, others collapsed) | 390 × 844 |

### 1. Board Data Model & Persistence (`viewer/app/boards.js`)

Create `viewer/app/boards.js` as the single hub module owning board persistence, validation, and reads/writes.

- **File path:** `path.join(hub.state.dir, 'boards.json')`.
- **Concurrency & durability:** Every write runs inside `hub.state.queued(boardsPath, ...)` using `atomicWrite` and `readJson` from `viewer/app/state.js` (same pattern as `settings.js`). If `boards.json` does not exist, treat as `{ version: 1, projects: {} }`.
- **Project identity key:** Resolve `(machine, projectPath)` via `projectLead.identity(hub, registry, machine, projectPath)` (`JSON.stringify([machineKey, normalizeProjectPath(projectPath)])`). This handles `hub` aliases and `multi:<id>` identically across browser requests and project-lead actions. If `machine` cannot be resolved in `registry`, throw `appError(404, 'machine not found')`. If `projectPath` is missing or empty, throw `appError(400, 'project is required')`.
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
  - Group name: `typeof name === 'string'`, trimmed, length 1–60, no `\r`, `\n`, or control characters (`[\x00-\x1f\x7f]`). Invalid -> `400`.
  - Uniqueness: case-insensitive (`name.toLowerCase()`) within a project. Duplicate on create or rename -> `409` (`'a group with that name already exists'`).
  - Max groups per project: 50. Exceeding on create -> `422` (`'at most 50 groups per project'`).
  - Group lookup helper (`resolveGroup(projectBoard, ref)`): matches exact `id` first, then case-insensitive trimmed `name`. Returns group object or `null`.
- **Operations exported by `viewer/app/boards.js`:**
  - `getBoard(hub, { machine, project })`:
    1. Resolves `identityKey` via `projectLead.identity(hub, registry, machine, project)`.
    2. Loads `boards.json` (read-only; does not write on GET) and `routes.listThreads(hub, true)`.
    3. Filters threads to `!t.archived && !special(t)` whose `projectLead.identity(hub, registry, t.machine, t.project) === identityKey`.
    4. For each matching thread, computes:
       - `is_stub`: `Boolean(t.stub && (!Array.isArray(t.sessions) || t.sessions.length === 0))`
       - `stored = projectBoard.items[t.id]`
       - `lane`: valid `stored?.lane` if in `LANES`, else `(is_stub ? 'backlog' : 'active')`
       - `group`: `stored?.group` if it matches an existing group id in `projectBoard.groups`, else `null`
       - `stage`: human-readable badge derived from `t.status` / `t.progress_stage` / `is_stub` (e.g., `is_stub` -> `'Saved for later'`; waiting on user (`t.status?.needs_user`) -> `'Needs you'`; else `t.status?.label` or `t.progress_stage` or `'Active'`)
       - `needs_user`: `Boolean(t.status?.needs_user)`
       - `waiting_on_parent`: `Boolean(t.waiting_on_parent)`
       - `depends_on_parent`: `Boolean(t.depends_on_parent)`
       - `ready`: `Boolean(t.ready)`
       - `updated_at`: `t.updated_at || t.created_at || ''`
       - `created_at`: `t.created_at || ''`
    5. Sorts items newest-updated first (`updated_at` descending, tie-break by `id`).
    6. Returns `{ machine, project: normalizeProjectPath(project), lanes: LANES, groups: projectBoard.groups, items }`.
  - `createGroup(hub, { machine, project, name })`: validates name, checks limit & uniqueness, appends `{ id, name }`, writes atomically, returns `{ group, groups }`.
  - `renameGroup(hub, { machine, project, groupRef, name })`: resolves group by id (or name when called from project-lead; 404 `'group not found'` if missing), validates new name, checks uniqueness against other groups, updates `group.name`, writes atomically, returns `{ group, groups }`.
  - `deleteGroup(hub, { machine, project, groupRef })`: resolves group (404 `'group not found'` if missing), removes it from `groups`, sets `item.group = null` on any item referencing `group.id`, writes atomically, returns `{ ok: true, deleted: group.id, groups }`.
  - `moveItems(hub, { machine, project, moves, allowedIds })`:
    - `moves` is a non-empty array (1–100 entries) of `{ thread, lane?, group? }`.
    - Validates every entry BEFORE mutating:
      - `thread` must be a non-empty string. If `allowedIds` is provided and `!allowedIds.has(thread)`, throw `appError(403, 'that thread is in another project; ask your assistant')`.
      - Loads thread records for all referenced ids; each must exist (404), be `!archived && !special(t)` (422 `'archived or special threads cannot be placed on the board'`), and match `identityKey` (403/422 `'thread does not belong to this project'`).
      - At least one of `lane` or `group` must be present on each move (`Object.hasOwn(move, 'lane') || Object.hasOwn(move, 'group')`), else `400`.
      - If `lane` is present: must be in `LANES`, else `400 'invalid lane'`.
      - If `group` is present: `null`, `''`, or `'none'` clears the group (`null`); otherwise must resolve via `resolveGroup(projectBoard, move.group)` to an existing group id, else `404 'group not found'`.
    - Inside `hub.state.queued(boardsPath, ...)`, applies all moves atomically: preserves existing `lane` (or default lane for that thread) when `lane` is omitted, preserves existing `group` when `group` is omitted, writes `boards.json`, and returns `{ updated: [{ thread_id, lane, group }, ...] }`.
  - `onStubOpened(hub, thread)`: called after `openStub` starts a lead session. Resolves `identityKey` for `(thread.machine, thread.project)`; if valid, sets `items[thread.id] = { lane: 'active', group: existingValidGroupOrNull }` under `boardsPath` queue. Errors are logged/swallowed only if machine resolution fails so opening a stub is never blocked by board metadata.
  - `onThreadArchived(hub, thread)`: called when a thread is archived. Resolves `identityKey` for `(thread.machine, thread.project)` and deletes `items[thread.id]` from `boards.json` if present (leaving groups intact).

### 2. Thread Lifecycle Integration (`viewer/app/threads.js`)

- In `openStub(hub, id, input)` (`viewer/app/threads.js:162`): after the lead session is started and saved (not on the `{ waiting: true }` early return), call `await require('./boards.js').onStubOpened(hub, thread)` so an opened stub automatically moves to `active` while retaining its topic group.
- In the thread archive handler (`viewer/app/threads.js` where `thread.archived = true` is persisted): call `await require('./boards.js').onThreadArchived(hub, thread)` so archived threads are cleaned out of `boards.json`.
- Also in `viewer/app/threads.js` (`createThread`): when `isStub === true` and `input.title` is explicitly passed alongside `input.message`, prefer `input.title` over `message` when computing `thread.title` (`const named = isStub ? (input.title || message) : ...`), so `save-idea --title "..." --message-file ...` keeps the explicit title while existing New thread calls (which omit `title` when `message` is present) behave identically.

### 3. Browser Hub HTTP API (`viewer/app/routes.js`, `viewer/app/API.md`)

Wire `/wheelchair/api/boards` in `viewer/app/routes.js` (behind existing cookie/origin auth in `server.js`, same as `/threads` and `/settings`):

- `GET /wheelchair/api/boards?machine=<m>&project=<p>`
  - Returns `200` with `boards.getBoard(hub, { machine, project })`.
- `POST /wheelchair/api/boards/groups`
  - Body `{ machine, project, name }` -> `201 { group, groups }`.
- `PATCH /wheelchair/api/boards/groups/:groupId`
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
  - `renderHead(catalog)`: toggle `#panel-board` visibility (`!selection || tab !== 'board'`) alongside `#panel-work` and `#panel-settings`, and mount/update `window.WCProjectBoard` when `selection && tab === 'board'` (and unmount/pause when hidden or selection becomes null).
  - Polling: when `selection && tab === 'board'`, refresh the board on the existing `wcPoller` cycle via `window.WCProjectBoard.refresh()` (guarded by request sequence number so stale replies from a previous project/tab are ignored).
- **`viewer/pages/project-board.js`:**
  - Exposes `window.WCProjectBoard` with `{ mount(container, { machine, project }), refresh(), unmount() }`.
  - **Toolbar:**
    - View mode segmented toggle (`By priority` [default] | `By topic`).
    - `+ New group` button (label `+ Group` at `<= 600px` or responsive text) opening a compact inline form (`<input>` + Save + Cancel) that calls `POST /wheelchair/api/boards/groups`.
    - Filter chip strip:
      - In `By priority` mode: `All`, one chip per topic group (`<name> (<count>)`), and `Ungrouped (<count>)`. Clicking a chip filters displayed cards across all lanes; if a selected group is deleted, reset filter to `All`.
      - In `By topic` mode: `All`, `Active (<count>)`, `Up next (<count>)`, `Backlog (<count>)`, `Someday (<count>)`.
      - `Manage groups` button toggles an inline group-management panel listing each group with an inline Rename input/save and Delete button (confirming or deleting cleanly with inline error reporting).
  - **By priority view:**
    - Desktop (`> 600px`): 4-column grid (`Active`, `Up next`, `Backlog`, `Someday`), each showing lane title and plain thread count badge (`n`).
    - Phone (`<= 600px`): stacked collapsible lane sections with chevron toggle button on each lane header; `Active` starts expanded, `Up next`, `Backlog`, and `Someday` start collapsed; user's expand/collapse choices persist across polls for the current project.
  - **By topic view:**
    - One column (desktop, responsive horizontal scroll or multi-column grid with `minmax(240px, 1fr)`) / collapsible section (phone, first non-empty group expanded) per topic group in saved order, followed by `Ungrouped`.
  - **Cards:**
    - Title (text) and status/category pills:
      - Status pill: `Needs you` (warn/amber pill) if `item.needs_user`, `Saved for later` if `item.is_stub`, otherwise stage pill (`Building` in blue pill, other stages in muted pill).
      - Cross-dimension pill: topic group name (or `Ungrouped`) in `By priority` view; priority lane label in `By topic` view.
    - Footer:
      - Primary link/action on the left:
        - Started thread: `<a href="/wheelchair/app/thread?id=...">Open →</a>`.
        - Unopened stub: `<button type="button" class="board-start">Start →</button>` that calls `POST /wheelchair/api/threads/:id/open`; if the response returns `{ waiting: true }` (waiting on parent), show a clear inline note / navigate to `/wheelchair/app/thread?id=...`; otherwise navigate to `/wheelchair/app/thread?id=...` (and refresh board state).
      - Move & Group controls on the right (matching mockups' `Move ▾` and `Group ▾`): accessible `<select>` controls (styled cleanly as compact button-like dropdowns with `aria-label="Move <title> to lane"` and `aria-label="Set group for <title>"`) that call `PUT /wheelchair/api/boards/items/:threadId` and immediately refresh the board on success, or display an inline error banner on failure.
  - **Empty state & scroll containment:**
    - Empty lane shows a subtle muted placeholder (e.g., `No threads`).
    - Empty project (zero non-archived threads) shows `No threads in this project yet.`
    - Zero horizontal document overflow (`document.documentElement.scrollWidth <= window.innerWidth`) at both desktop (`1280×800`) and phone (`390×844`); filter strip scrolls horizontally inside itself on phone (`overflow-x: auto`).
  - **Preserving drafts across polls:** while the inline `+ New group` or `Manage groups` rename input is focused or has unsaved text, skip replacing that form DOM during background polls.
- **`viewer/pages/views.css`:**
  - Add `.proj-board` styles using existing theme CSS variables from `app.css`/`views.css` so both dark and light themes (and custom themes) render with proper contrast, matching the agreed mockups' layout and spacing.

### 5. Project Lead Actions & CLI (`viewer/app/wc.js`, `viewer/app/project-lead-actions.js`, `protocol/app/project-lead.md`)

- **Allowlist & CLI (`viewer/app/wc.js`):**
  - Add `'board'`, `'board-group'`, `'board-move'`, `'save-idea'` to the `projectLead` allowlist in `assistantRequest` (never to personal assistant unless explicitly desired; keep scoped to `projectLead`).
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
  - `board`: calls `boards.getBoard(hub, { machine: source.machine, project: source.project })`, runs `clean` on items (same isolation guarantee as `threads`), returns `{ ok: true, ...result }`.
  - `board-group`: dispatches `create`, `rename`, or `delete` on `boards.js` using `{ machine: source.machine, project: source.project }`, returns `{ ok: true, ...result }`.
  - `board-move`: calls `boards.moveItems(hub, { machine: source.machine, project: source.project, moves: input.moves, allowedIds: allowed })`, returns `{ ok: true, updated }`.
  - `save-idea`:
    1. Validates `input.message` is a non-empty string (`400 'message is required'`).
    2. Pre-validates `lane` (default `'backlog'`; must be in `LANES`) and `group` (if provided and non-null, must resolve in the project's current board groups; `404 'group not found'`) BEFORE creating the stub so a bad lane/group never leaves an orphan stub behind.
    3. Creates the unopened stub via `hub.createThread({ project: source.project, machine: source.machine, stub: true, message: input.message.trim(), ...(input.title ? { title: input.title } : {}) })`.
    4. Persists its board placement via `boards.moveItems(hub, { machine: source.machine, project: source.project, moves: [{ thread: thread.id, lane, group: resolvedGroupId }] })`.
    5. Returns `{ ok: true, thread: thread.id, url: '/wheelchair/app/thread?id=' + thread.id, lane, group: resolvedGroupId }`.
- **Protocol (`protocol/app/project-lead.md`):**
  - Add `board`, `board-group`, `board-move`, and `save-idea` to the Actions table with exact syntax and return shapes.
  - Note in **Talking and acting** that the project lead may inspect and organize its project's board and save "later" ideas when asked, and must never reorganize unprompted or touch another project.

### 6. Routers & User Guide

- Update `viewer/AGENTS.md` to add `app/boards.js` and `pages/project-board.js` to the file/role table.
- Update `docs/guide/projects-and-tools.md` ("What can I see on the Projects page?" — mention the **Board** tab with priority lanes and topic groups, plus update `Source:` lines).
- Update `docs/guide/assistant-and-project-lead.md` ("What can a project lead do?" — mention organizing the project's Board and saving "later" ideas when asked, plus update `Source:` lines).
- Update `docs/guide/README.md` if any new guide question is added.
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

1. Board store, HTTP API, lifecycle hooks, project-lead board actions, CLI parsing, and protocol rules:
   ```bash
   node --test viewer/test/project-board.test.js viewer/test/project-lead.test.js viewer/test/wc-cli.test.js viewer/test/protocol-rules.test.js
   ```
2. Browser specs (Board tab desktop & phone layout, horizontal scroll containment, lane/group CRUD, By priority / By topic views, opening stubs, Projects Work/Settings regression, project-lead UI):
   ```bash
   npx --prefix viewer playwright test viewer/test/app-project-board.spec.js viewer/test/app-views.spec.js viewer/test/app-project-lead.spec.js
   ```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** *(pending start)*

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

- 2026-12-02: IDEA.md confirmed. Checked `session leads`: zero active overlapping threads. Started designer session (`design-1`) alongside Q1.
- 2026-12-02: All design decisions (D8–D12) and mockups agreed. Designer stopped. Checked `session leads` before review: zero active overlapping threads. Wrote full Spec and set `status: ready-for-review`.

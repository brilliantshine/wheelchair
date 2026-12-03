---
slug: auto-group-threads
status: ready-for-review
created: 2026-12-02
---

# Auto-place threads into project groups

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

(None — all planning questions settled.)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Add a Group picker on both the New thread form (defaulting to Auto, plus each project group and explicit Ungrouped) and the Thread page header; choosing a named group or explicit Ungrouped prevents auto-placement. | Matches Collin's goal of specifying a group in threads and stops agents from re-grouping a thread the user explicitly left ungrouped. | user |
| 2 | Overlap with fd891ce1f25f: Keep the plan as it is for `viewer/app/boards.js` placement tracking and `docs/guide/projects-and-tools.md` updates; at this time `fd891ce1f25f` is doing board UI search/drag and guide updates and not doing `boards.js` placement tracking or move-API changes (overlap card 6a8a8b78-0bb1-41bd-91d3-758747c91cc0) | The two threads cover different parts (board UI vs auto-placement and thread pickers) and should both proceed. | user |
| 3 | When a project has groups but none clearly fits the thread, leave the thread ungrouped and never create new groups automatically. | Keeps the board's group list under the user's control. | user |
| 4 | When a lead creates a new stub via a `stub` card, it checks the project's groups and sets a fitting `group` right away; if the stub is still ungrouped when opened later, its own lead tries to place it. | Places agent-created stubs on the board immediately even when Project lead is off, with the stub's own lead as fallback. | user |
| 5 | Automatic "Save for later" group-placement requests to the Project lead are sent as hidden background requests (`[wc:from app]`) rather than visible chat messages. | Keeps the Project lead conversation clean for user chats while saved ideas quietly land in their group on the board. | user |
| 6 | Agreed mockups: `docs/plans/auto-group-threads/artifacts/mockup-new-desktop.html`, `mockup-new-phone.html`, `mockup-thread-desktop.html`, `mockup-thread-phone.html` (version 1). | Collin confirmed all four mockups as-is. | user |
| 7 | Expose a scoped ordinary-lead board surface (`wc.js board groups` and `wc.js board place <group>`) that can only read its own project's groups and place its own thread when ungrouped and not explicitly pinned; ordinary leads cannot create/rename/delete groups or move other threads. | Enforces least privilege and keeps group management with the user and Project lead. | defaulted |
| 8 | For "Save for later" with file attachments (`files >= 1`), trigger the Project lead auto-placement request when `POST /wheelchair/api/threads/:id/stub-attachments` finalizes (`done: true`) rather than before attachments are saved. | Ensures the Project lead sees the full saved idea including attachment paths, and avoids racing with `saving_files`. | defaulted |
| 9 | Deleting a board group clears both `group` and `group_explicit` on affected items; changing a thread's lane via `setThreadLane` preserves both `group` and `group_explicit`. | Prevents threads whose group was deleted from staying permanently locked out of placement, while preserving user choices across lane transitions (e.g. opening a stub). | defaulted |

## Spec

### Mockups

- `docs/plans/auto-group-threads/artifacts/mockup-new-desktop.html` — New thread screen with Group picker (Auto selected), 1280×800
- `docs/plans/auto-group-threads/artifacts/mockup-new-phone.html` — New thread screen with Group picker (Auto selected), 390×844
- `docs/plans/auto-group-threads/artifacts/mockup-thread-desktop.html` — Thread page header with Group picker (Board & Groups selected), 1280×800
- `docs/plans/auto-group-threads/artifacts/mockup-thread-phone.html` — Thread page header with Group picker (Board & Groups selected), 390×844

### 1. Board state and explicit placement (`viewer/app/boards.js`)

- Extend each item in `boards.json` (`projects[identityKey].items[threadId]`) with an optional boolean `group_explicit` (absent or `false` for existing entries and auto-placed/unplaced threads; `true` when explicitly chosen by the user, including explicit Ungrouped).
- `getBoard(hub, { machine, project })`: include `group_explicit: Boolean(stored?.group_explicit)` on every returned item.
- Add `getThreadGroup(hub, thread)`: resolves the thread's project board without scanning all threads and returns `{ groups: board.groups, group: validGroup(board, stored?.group), group_explicit: Boolean(stored?.group_explicit) }`.
- `moveItems(hub, { machine, project, moves, allowedIds, source, ifAuto })`:
  - `source`: `'user'` (default for browser `PUT /wheelchair/api/boards/items/:id`) or `'agent'` (used by Project lead `board-move` and internal auto-placement).
  - When a move omits `group` (lane-only move), preserve both `existing?.group` (validated via `validGroup`) and `Boolean(existing?.group_explicit)`.
  - When a move includes `group`:
    - If `ifAuto === true`: inside `change(...)`, if `validGroup(board, existing?.group) !== null` OR `existing?.group_explicit === true`, skip changing `group` (preserve existing item; mark `{ thread_id, ...item, skipped: true }`). Otherwise apply the move with `group_explicit: false`.
    - If `ifAuto` is not true: apply `group` (`null` for `null`/`''`/`'none'`, else resolved group id; 404 `group not found` if unknown) and set `group_explicit: source === 'user'` (or preserve `false` when `source === 'agent'`).
- Add `placeThreadIfAuto(hub, thread, groupRef)`:
  - Validates `thread` is not archived or `special(thread)`, and `groupRef` is a non-empty string not equal to `'none'` or `'ungrouped'` (case-insensitive, else 400).
  - Inside `change(hub, identityKey, ...)`:
    - If `board.groups.length === 0`, return `{ placed: false, reason: 'no-groups', group: null, group_explicit: Boolean(existing?.group_explicit) }`.
    - If `validGroup(board, existing?.group) !== null` or `existing?.group_explicit === true`, return `{ placed: false, reason: 'already-set', group: validGroup(board, existing?.group), group_explicit: Boolean(existing?.group_explicit) }`.
    - Resolve `groupRef` via `resolveGroup(board, groupRef)`; if not found, throw 404 `group not found`.
    - Save `{ lane: LANES.includes(existing?.lane) ? existing.lane : defaultLane(thread), group: resolved.id, group_explicit: false }` and return `{ placed: true, group: resolved.id, group_name: resolved.name }`.
- Add `setThreadBoard(hub, thread, { lane, group, group_explicit })` (or extend `setThreadLane`):
  - `setThreadLane(hub, thread, lane)` MUST preserve both `validGroup(board, existing?.group)` and `Boolean(existing?.group_explicit)` so opening a stub or setting `up_next` never loses an explicit choice.
- `deleteGroup(hub, ...)`: when deleting a group, for every item with `item.group === group.id`, set `item.group = null` and `delete item.group_explicit`.

### 2. Ordinary lead board surface (`viewer/app/wc.js`, `machine/service.js`, `viewer/app/routes.js`)

- **`wc.js`:** add `board` subcommand group:
  - `wc.js board groups`: POSTs `{ action: 'groups' }` to `/v1/agent/board` on the local machine service.
  - `wc.js board place <group>`: requires `<group>` argument; POSTs `{ action: 'place', group }` to `/v1/agent/board`.
  - Uses the same `postSessionWithRetry` / token auth as `session` commands.
- **`machine/service.js`:**
  - Add `/v1/agent/board` endpoint alongside `/v1/agent/session`.
  - Reject `agent.project_lead` and `agent.assistant` (keep existing 403 allowlist), and relay `{ ...body, calling_session: agent.session }` to hub `POST /wheelchair/api/agent/board`.
- **Hub `POST /wheelchair/api/agent/board` (`viewer/app/routes.js`):**
  - Look up the calling thread via `threads.threadBySession(hub, body.calling_session)`.
  - Require the calling session to be live with `role === 'lead'`, and the thread not archived and not `special(thread)` (otherwise 403 `only a thread lead may do that`).
  - `action === 'groups'`: call `boards.getThreadGroup(hub, thread)` and return `{ ok: true, groups, group, group_explicit, can_auto_place: groups.length > 0 && group === null && !group_explicit }`.
  - `action === 'place'`: call `boards.placeThreadIfAuto(hub, thread, body.group)` and return `{ ok: true, ...result }`.

### 3. Thread creation, "Save for later", and Project lead auto-placement (`viewer/app/threads.js`, `viewer/app/routes.js`, `viewer/app/project-lead.js`, `viewer/app/project-lead-actions.js`)

- **`threads.createThread(hub, input)` (`POST /wheelchair/api/threads`):**
  - Accept optional `input.group`:
    - `undefined` or `'auto'`: auto mode (no explicit placement).
    - `null`, `''`, or `'none'`: explicit Ungrouped (`group: null, group_explicit: true`).
    - Any other string: validate BEFORE saving the thread that the group exists on that project's board (404 `group not found` if not); after saving the thread, write `{ lane: input._initial_lane || defaultLane(thread), group: resolved.id, group_explicit: true }` to `boards.json`.
  - When `isStub === true` and `input.group` is auto (`undefined` or `'auto'`) and `!input._skip_auto_group` (where `project-lead save-idea` sets `_skip_auto_group: true` so it never triggers an auto-group loop on itself):
    - If `files === 0` (no pending attachments), call `projectLead.requestAutoGroup(hub, thread)` in the background (non-fatal: log and swallow errors so `POST /wheelchair/api/threads` still succeeds).
    - If `files >= 1`, `thread.saving_files` is `true`; defer calling `projectLead.requestAutoGroup(hub, thread)` until `POST /wheelchair/api/threads/:id/stub-attachments` receives `done: true` (and `thread` is still an unopened stub with `group === null && !group_explicit`).
- **`projectLead.requestAutoGroup(hub, thread)` (`viewer/app/project-lead.js`):**
  - If `!(await isOn(hub))`, return `{ requested: false, reason: 'off' }`.
  - Read `boards.getThreadGroup(hub, thread)`. If `groups.length === 0`, `group !== null`, or `group_explicit === true`, return `{ requested: false }`.
  - Ensure the project's Project lead conversation exists via `ensure(hub, { machine: thread.machine, path: thread.project })`.
  - Build a hidden `[wc:from app]` placement prompt naming the saved thread's `id`, `title`, a bounded excerpt of `thread.context` (up to 600 chars), and the project's existing group names, instructing the Project lead to run `node <root>/viewer/app/wc.js project-lead board-move <id> --group "<name>" --if-auto` if one clearly fits, or leave it ungrouped if none fits, and never create a new group.
  - Enqueue and deliver with `source: 'app'` (not `'user'`):
    - Extend `projectLead.message(hub, plThread, text, { source = 'user' } = {})` so hidden app requests use `source: 'app'` when starting/restarting the Project lead if no live lead session exists, or enqueue with `source: 'app'` directly onto the live Project lead session.
    - Verify hidden `[wc:from app]` messages and their replies are excluded from the visible Project lead chat transcript (`viewer/app/views.js` / transcript filtering — same rule as `[wc:from ...]` messages in ordinary threads).
  - Never throw out of `requestAutoGroup` to callers of `createThread` or `stub-attachments`; log errors to `console.error`.
- **`project-lead board-move` (`viewer/app/wc.js`, `viewer/app/project-lead-actions.js`):**
  - Support optional `--if-auto` boolean flag on `wc.js project-lead board-move` (sets `if_auto: true` in request body).
  - `project-lead-actions.js` passes `source: 'agent'` and `ifAuto: Boolean(input.if_auto)` to `boards.moveItems(...)`.

### 4. Agent-created stubs (`viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/threads.js`)

- **`viewer/app/card.js`:** add optional `group` field to `stub` card spec (`optional(text)` with trimmed length 1–60, not `'none'`/`'ungrouped'`). Refuse `group` when `adds_to` is present (`"group cannot be used with adds_to"`).
- **`viewer/app/cards.js` & `viewer/app/threads.js` (`createStub`):**
  - When `card.group` is present (and `!card.adds_to`), validate that `card.group` resolves to an existing group on the parent project's board BEFORE creating the child thread (throw 422 `no such group` if not found).
  - After saving the child stub, write `{ lane: 'up_next', group: resolved.id, group_explicit: false }` to `boards.json` (so it appears in that group on the board immediately).
  - If `card.group` is omitted, keep existing behavior (`lane: 'up_next'`, `group: null`, `group_explicit: false`); when the user later opens that stub, its own lead will run `wc.js board groups` and place it if a group fits.

### 5. UI: New thread screen and Thread page header

- **New thread screen (`viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/new.js`):**
  - Match `mockup-new-desktop.html` and `mockup-new-phone.html`.
  - When project or machine selection changes, fetch `GET /wheelchair/api/boards?machine=<m>&project=<p>`. Ignore stale responses from earlier selections (monotonic request counter).
  - If `groups.length > 0`, show the Group field with `<select id="new-group">` containing:
    - `<option value="auto">Auto (let lead pick)</option>` (default selected)
    - One `<option value="<g.id>"><g.name></option>` per group
    - `<option value="none">Ungrouped</option>`
  - If `groups.length === 0` or board fetch fails, hide the Group field and omit `group` on submit.
  - On both **Start** and **Save for later**, include `group` in `POST /wheelchair/api/threads`: omit when `auto`, send `'none'` when `none`, or send the selected group id.
- **Thread page header (`viewer/pages/thread.html`, `viewer/pages/thread.css`, `viewer/pages/thread.js`, `viewer/app/routes.js`):**
  - Match `mockup-thread-desktop.html` and `mockup-thread-phone.html`.
  - In `GET /wheelchair/api/threads/:id`, for non-special threads include `board: { group, group_explicit, groups }` from `boards.getThreadGroup(hub, thread)`.
  - On the Thread page, when `!thread.archived && !special && thread.board?.groups?.length > 0`, render the compact Group `<select>` in the header showing each project group plus `Ungrouped` (`value="none"`), with the current group (or `none`) selected.
  - On change, send `PUT /wheelchair/api/boards/items/<thread.id>` with `{ machine: thread.machine, project: thread.project, group: value === 'none' ? null : value }`. Disable while saving; on error, revert to previous value and show inline error feedback.
  - On thread poll/refresh, update the `<select>` options and selected value unless the user is actively focused on it or a save is in flight.

### 6. Protocol and user guide updates

- **`protocol/app/lead.md`:**
  - In Step 1 (Starting) and Stubs (opening a stub): on the first turn (alongside posting the `title` card), run `node <root>/viewer/app/wc.js board groups`. If `can_auto_place` is true and one existing group clearly fits, run `node <root>/viewer/app/wc.js board place <group>`. If there are no groups, none clearly fits, or `can_auto_place` is false, leave it as is and never create a new group.
  - In Stubs: before posting a new `stub` card (without `adds_to`), run `wc.js board groups` and set `"group"` on the `stub` card if an existing group clearly fits.
- **`protocol/app/cards.md`:** list `node <root>/viewer/app/wc.js board <groups|place> ...` in "The commands, in one place".
- **`protocol/app/cards-lead.md`:** document the optional `group` field on `stub` cards and the `adds_to` refusal.
- **`protocol/app/project-lead.md`:** document hidden `[wc:from app]` auto-group requests for "Save for later" ideas, and document `--if-auto` on `board-move` (never create groups, never override user-set/explicitly-ungrouped threads).
- **`viewer/app/API.md`:** document `group` on `POST /wheelchair/api/threads`, `board` on `GET /wheelchair/api/threads/:id`, `group_explicit` on board items, and `POST /wheelchair/api/agent/board`.
- **`docs/guide/projects-and-tools.md`, `docs/guide/stubs.md`, `docs/guide/assistant-and-project-lead.md`:** update user-facing answers and `Source:` line references per `CONTRIBUTING.md`.

### Non-goals

- Automatically creating new groups when a project has no groups or when no existing group fits.
- Re-grouping threads that already belong to a group or were explicitly set to Ungrouped by the user.
- Changing the Project board page's drag/search layout (owned by thread `fd891ce1f25f`).

### Validation commands

Targeted suites covering every area this Spec touches (per `CONTRIBUTING.md` and `AGENTS.md`, full run is the pusher's):

```bash
node --test viewer/test/project-board.test.js viewer/test/project-lead.test.js viewer/test/app-new-thread.test.js viewer/test/app-hub.test.js
bash machine/test/run.sh
npx --prefix viewer playwright test viewer/test/app-new-thread.spec.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-project-board.spec.js viewer/test/app-project-lead.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log

- 2026-12-02: IDEA.md confirmed in `thorough` mode. Created PLAN.md and messaged `wc-fd891ce1f25f-lead` to check board overlap.
- 2026-12-02: All design questions (Q1–Q4), overlap with `fd891ce1f25f`, Watch List, and mockups settled. Set `status: ready-for-review`.

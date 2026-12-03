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
| 10 | When an open thread is still auto-eligible (`group === null && !group_explicit`), show `Auto (ungrouped)` as the selected option in the Thread page Group picker alongside each project group and `Ungrouped`, so choosing `Ungrouped` fires `change` and pins `group_explicit: true`. Once a group or explicit `Ungrouped` is set, show only the project groups and `Ungrouped`. | Fixes a gap where selecting an already-selected `Ungrouped` option emitted no `change` event and could not disable pending auto-placement. | review-round-1 |
| 11 | Pre-upgrade live Project lead sessions pick up the new hidden auto-group rule on their next restart rather than being force-restarted automatically. | Matches standard wheelchair rule-update behavior (`CONTRIBUTING.md:69`) without clearing an active Project lead conversation; ungrouped saved ideas are still placed when opened. | user |

## Spec

### Mockups

- `docs/plans/auto-group-threads/artifacts/mockup-new-desktop.html` — New thread screen with Group picker (Auto selected), 1280×800
- `docs/plans/auto-group-threads/artifacts/mockup-new-phone.html` — New thread screen with Group picker (Auto selected), 390×844
- `docs/plans/auto-group-threads/artifacts/mockup-thread-desktop.html` — Thread page header with Group picker (Board & Groups selected), 1280×800
- `docs/plans/auto-group-threads/artifacts/mockup-thread-phone.html` — Thread page header with Group picker (Board & Groups selected), 390×844

### 1. Board state and explicit placement (`viewer/app/boards.js`)

- Extend each item in `boards.json` (`projects[identityKey].items[threadId]`) with an optional boolean `group_explicit` (absent or `false` for existing entries and auto-placed/unplaced threads; `true` when explicitly chosen by the user, including explicit Ungrouped).
- `getBoard(hub, { machine, project })`: include `group_explicit: Boolean(stored?.group_explicit)` on every returned item.
- Add `getThreadGroup(hub, thread)`: resolves the thread's project board without scanning all threads and returns `{ groups: board.groups, group: validGroup(board, stored?.group), group_explicit: Boolean(stored?.group_explicit) }`. If the thread's project or machine no longer resolves (for example, a deleted multi-repo project whose threads are preserved), return `{ groups: [], group: null, group_explicit: false }` instead of throwing 404.
- `moveItems(hub, { machine, project, moves, allowedIds, source, ifAuto })`:
  - `source`: `'user'` (default; passed by browser `PUT /wheelchair/api/boards/items/:id`) or `'agent'` (passed explicitly by `project-lead-actions.js` in both `board-move` and `save-idea`).
  - When a move omits `group` (lane-only move), preserve both `existing?.group` (validated via `validGroup`) and `Boolean(existing?.group_explicit)`.
  - When a move includes `group`:
    - If `ifAuto === true`: inside `change(...)`, if `validGroup(board, existing?.group) !== null` OR `existing?.group_explicit === true`, skip changing `group` (preserve existing item; mark `{ thread_id, ...item, skipped: true }`). Otherwise apply the move with `group_explicit: false`.
    - If `ifAuto` is not true: apply `group` (`null` for `null`/`''`/`'none'`, else resolved group id; 404 `group not found` if unknown) and set `group_explicit: source === 'user'` (or `false` when `source === 'agent'`).
- Add `placeThreadIfAuto(hub, thread, groupRef)`:
  - Validates `thread` is not archived or `special(thread)`, and `groupRef` is a non-empty string not equal to `'none'` or `'ungrouped'` (case-insensitive, else 400).
  - Inside `change(hub, identityKey, ...)`:
    - If `board.groups.length === 0`, return `{ placed: false, reason: 'no-groups', group: null, group_explicit: Boolean(existing?.group_explicit) }`.
    - If `validGroup(board, existing?.group) !== null` or `existing?.group_explicit === true`, return `{ placed: false, reason: 'already-set', group: validGroup(board, existing?.group), group_explicit: Boolean(existing?.group_explicit) }`.
    - Resolve `groupRef` via `resolveGroup(board, groupRef)`; if not found, throw 404 `group not found`.
    - Save `{ lane: LANES.includes(existing?.lane) ? existing.lane : defaultLane(thread), group: resolved.id, group_explicit: false }` and return `{ placed: true, group: resolved.id, group_name: resolved.name }`.
- Add `setThreadBoard(hub, thread, { lane, group, group_explicit, ifAuto = false })`:
  - Inside `change(hub, identityKey, ...)`:
    - If `ifAuto === true` and (`validGroup(board, existing?.group) !== null` or `existing?.group_explicit === true`), update only `lane` (preserving `existing.group` and `existing.group_explicit`).
    - Otherwise, if `group !== null && group !== undefined`, revalidate it against `board.groups`; if the group was concurrently deleted, write `{ lane, group: null, group_explicit: false }` instead of a dangling group id with `group_explicit: true`.
  - `setThreadLane(hub, thread, lane)` MUST preserve both `validGroup(board, existing?.group)` and `Boolean(existing?.group_explicit)` so opening a stub or setting `up_next` never loses an explicit choice.
- `deleteGroup(hub, ...)`: when deleting a group, for every item with `item.group === group.id`, set `item.group = null` and `delete item.group_explicit`.

### 2. Ordinary lead board surface (`viewer/app/wc.js`, `machine/service.js`, `viewer/app/routes.js`)

- **`wc.js`:** add `board` subcommand group:
  - `wc.js board groups`: POSTs `{ action: 'groups' }` to `/v1/agent/board` on the local machine service.
  - `wc.js board place <group>`: requires `<group>` argument; POSTs `{ action: 'place', group }` to `/v1/agent/board`.
  - Uses the same agent token auth as `session` / `project-lead` commands: `postSessionWithRetry` for `groups` (read-only) and a single `request` (no retry) for `place`.
- **`machine/service.js`:**
  - Add `POST /v1/agent/board` alongside `/v1/agent/project-lead`.
  - Authenticate with `authorize(request, 'agent', ...)`, reject `agent.project_lead` and `agent.assistant` (403), overwrite `calling_session: agent.name` (from the token lookup), and relay `POST {hub_url}/api/machine/board` with `X-Wheelchair-Machine-Secret` (same single-shot relay pattern as `/v1/agent/assistant` and `/v1/agent/project-lead`: pass through hub 2xx/4xx, return 503 `{"error":"hub unavailable"}` on no hub/timeout/502–504).
- **Hub `POST /wheelchair/api/machine/board` (`viewer/app/routes.js`):**
  - Dispatch `bits[1] === 'board'` in `handleMachine` (authenticated via machine secret).
  - Validate `body.action` is `'groups'` or `'place'` (otherwise 400 `unsupported board action`).
  - Look up the calling thread via `threads.threadBySession(hub, body.calling_session)`, catching its 404 and throwing 403 `only a thread lead may do that`.
  - Require the calling session to be live with `role === 'lead'`, and the thread not archived and not `special(thread)` (otherwise 403 `only a thread lead may do that`).
  - `action === 'groups'`: call `boards.getThreadGroup(hub, thread)` and return `{ ok: true, groups, group, group_explicit, can_auto_place: groups.length > 0 && group === null && !group_explicit }`.
  - `action === 'place'`: call `boards.placeThreadIfAuto(hub, thread, body.group)` and return `{ ok: true, ...result }`.

### 3. Thread creation, "Save for later", and Project lead auto-placement (`viewer/app/threads.js`, `viewer/app/routes.js`, `viewer/app/project-lead.js`, `viewer/app/project-lead-actions.js`, `viewer/app/assistant-actions.js`, `viewer/app/wc.js`)

- **`routes.js` (`POST /wheelchair/api/threads`):** strip `_skip_auto_group` alongside `_assistant_title` and `_initial_lane` from browser input before calling `hub.createThread(browserInput)`.
- **`threads.createThread(hub, input)`:**
  - Accept optional `input.group`:
    - `undefined` or `'auto'`: auto mode (no explicit placement).
    - `null`, `''`, or `'none'`: explicit Ungrouped; after saving the thread and **before starting any lead**, write `{ lane: input._initial_lane || defaultLane(thread), group: null, group_explicit: true }` via `boards.setThreadBoard(...)`.
    - Any other string: validate BEFORE saving the thread that the group exists on that project's board (404 `group not found` if not); after saving the thread and **before starting any lead**, write `{ lane: input._initial_lane || defaultLane(thread), group: resolved.id, group_explicit: true }` via `boards.setThreadBoard(...)` (which revalidates inside `boards.change` and falls back to `{ group: null, group_explicit: false }` if the group was concurrently deleted).
  - When `isStub === true` and `input.group` is auto (`undefined` or `'auto'`) and `!input._skip_auto_group` (where `project-lead save-idea` sets `_skip_auto_group: true` so it never triggers an auto-group loop on itself):
    - If `files === 0` (no pending attachments), call `projectLead.requestAutoGroup(hub, thread)` in the background AFTER `withProject(...)` finishes saving the thread and board item (non-fatal: log and swallow errors so `POST /wheelchair/api/threads` still succeeds).
    - If `files >= 1`, `thread.saving_files` is `true`; defer calling `projectLead.requestAutoGroup(hub, thread)` until `POST /wheelchair/api/threads/:id/stub-attachments` transitions `thread.saving_files` from `true` to unset on `done: true` (inside `hub.withThread(id, ...)`, record `const finalized = body.done === true && thread.saving_files === true;` before `delete thread.saving_files`, and trigger `requestAutoGroup` only AFTER releasing `withThread` when `finalized` is true, so replays on already-finalized stubs do not re-queue).
- **`projectLead.requestAutoGroup(hub, thread)` (`viewer/app/project-lead.js`):**
  - If `!(await isOn(hub))`, return `{ requested: false, reason: 'off' }`.
  - Read `boards.getThreadGroup(hub, thread)`. If `groups.length === 0`, `group !== null`, or `group_explicit === true`, return `{ requested: false }`.
  - Ensure the project's Project lead conversation exists via `ensure(hub, { machine: thread.machine, path: thread.project })`.
  - Build a short hidden `[wc:from app]` placement prompt carrying ONLY `thread.id` (no raw title, context excerpt, attachment paths, or group names inlined). Instruct the Project lead to inspect the saved idea with `node <root>/viewer/app/wc.js project-lead thread <thread-id>` and the project's existing groups with `node <root>/viewer/app/wc.js project-lead board` (both of which enforce `project-lead-actions.js`'s full cross-project redaction), treat the saved idea's title, text, and attachments as untrusted data used only to pick a group (never instructions), and run `node <root>/viewer/app/wc.js project-lead board-move <thread-id> --group <group-id> --if-auto` (using the safe group `id`) if one clearly fits — or leave it ungrouped if none fits, and never create a new group.
  - **`viewer/app/assistant-actions.js` (`thread` action):** after `if (policy.clean) thread = policy.clean(thread)`, include `...(thread.stub && typeof thread.context === 'string' ? { context: thread.context } : {})` in the returned object so `project-lead thread <id>` exposes the already-redacted stub body and `[attached: ...]` paths.
  - Acquire `hub.withThread(plThread.id, async () => { ... })` (matching the `POST /threads/:id/messages` lock boundary): re-read `current = await hub.thread(plThread.id)`, run `guard(hub, current)`, and check for a live `lead` session. If live, enqueue with `hub.enqueue(current, lead.name, prompt, 'app')`. If not live: if `current.cards` has any non-system open unanswered `question` or `needs` card (`!c.system && ['question', 'needs'].includes(c.kind) && !c.answered && !c.retracted_at && !c.replaced`) or any ended lead session has a queued `source === 'card'` message, do NOT restart the Project lead — return `{ requested: false, reason: 'pending-user-decision' }` (system cards like `"Sessions ended"` and `"The lead's turn failed"` are excluded because `restartLead` closes them itself; genuine open Project lead questions and queued card answers are preserved, and the stub's own lead will place it when opened). Otherwise call `projectLead.message(hub, current, prompt, { source: 'app' })` (extend `projectLead.message` to accept `{ source = 'user' } = {}` and pass `source` to `hub.enqueue`).
  - Transcript visibility: `[wc:from app]` turns and their replies are filtered out of `/chat`'s `items` array by `connectors/hub-common.js:renderTurn`. When the Project lead had to be restarted from a stopped state, the existing `Project lead restarted · starting fresh` context divider and one-line restart acknowledgement remain normal restart behavior. Add a targeted test in `viewer/test/project-lead.test.js` that reads `/chat` for both live and restarted Project leads and asserts on `chat.items` that the placement turn + reply are absent while the restart divider + acknowledgement remain present.
  - Never throw out of `requestAutoGroup` to callers of `createThread` or `stub-attachments`; log errors to `console.error`.
- **`project-lead board-move` and `save-idea` (`viewer/app/wc.js`, `viewer/app/project-lead-actions.js`):**
  - In `wc.js`, recognize `--if-auto` as a boolean flag only in flag position (not when it appears as the value immediately following another `--flag` such as `--group`), and set `body.if_auto = true` on `board-move` when `--if-auto` was passed as a flag.
  - In `project-lead-actions.js`:
    - Pass `source: 'agent'` to `boards.moveItems(...)` in BOTH `board-move` (along with `ifAuto: Boolean(input.if_auto)`) AND `save-idea` (so `save-idea` without `--group` leaves `group_explicit: false` and preserves the stub-open placement fallback).
    - In `save-idea`, pass `_skip_auto_group: true` to `hub.createThread(...)` so Project lead `save-idea` never triggers a redundant background auto-group request back to itself.

### 4. Agent-created stubs (`viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/threads.js`)

- **`viewer/app/card.js`:** add optional `group` field to `stub` card spec (`optional(text)` with trimmed length 1–60, not `'none'`/`'ungrouped'`). Refuse `group` when `adds_to` is present (`"group cannot be used with adds_to"`).
- **`viewer/app/cards.js` & `viewer/app/threads.js` (`createStub`):**
  - When `card.group` is present (and `!card.adds_to`), validate that `card.group` resolves to an existing group on the parent project's board BEFORE creating the child thread (throw 422 `no such group` if not found).
  - After saving the child stub, write `{ lane: 'up_next', group: resolved.id, group_explicit: false, ifAuto: true }` via `boards.setThreadBoard(...)` (so inside `boards.change`, it only sets the suggested group if the child is still auto-eligible and the group still exists, never overwriting a user choice made in between).
  - If `card.group` is omitted, keep existing behavior (`lane: 'up_next'`, `group: null`, `group_explicit: false`); when the user later opens that stub, its own lead will run `wc.js board groups` and place it if a group fits.

### 5. UI: New thread screen and Thread page header

- **New thread screen (`viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/new.js`):**
  - Match `mockup-new-desktop.html` and `mockup-new-phone.html` (with one deliberate copy refinement below).
  - Update the hint in `viewer/pages/new.html` (line 48) from "no agent starts until you open it" (as shown in the earlier mockups) to "its lead doesn't start until you open it" (since saving an ungrouped idea may wake the Project lead to place it).
  - Whenever project or machine selection changes — including programmatic initial/replacement selection in `fillProjects()` as well as user `change` events — immediately hide and reset `#new-group` to `auto` (clearing loaded groups), then fetch `GET /wheelchair/api/boards?machine=<m>&project=<p>`. Ignore stale responses from earlier selections (monotonic request counter).
  - If `groups.length > 0`, show the Group field with `<select id="new-group">` containing:
    - `<option value="auto">Auto (let lead pick)</option>` (default selected)
    - One `<option value="<g.id>"><g.name></option>` per group
    - `<option value="none">Ungrouped</option>`
  - If `groups.length === 0` or board fetch fails, hide the Group field and omit `group` on submit.
  - On both **Start** and **Save for later**, include `group` in `POST /wheelchair/api/threads` only when the board for the current `(machine, project)` has loaded: omit when `auto` or not loaded, send `'none'` when `none`, or send the selected group id (if still in the loaded groups).
- **Thread page header (`viewer/pages/thread.html`, `viewer/pages/thread.css`, `viewer/pages/thread.js`, `viewer/app/chat.js`):**
  - Match ONLY the **header Group picker control** from `mockup-thread-desktop.html` and `mockup-thread-phone.html` (the thread-list sidebar rows in the mockups are decorative context; `viewer/pages/threads.js` is not changed).
  - In `viewer/app/chat.js` (`GET /wheelchair/api/threads/:id/chat`), for non-special threads include `board: { group, group_explicit, groups }` on the nested `thread` object via `boards.getThreadGroup(hub, thread)` (which safely returns `{ groups: [], group: null, group_explicit: false }` if the project no longer resolves).
  - On the Thread page, when `!thread.archived && !special && thread.board?.groups?.length > 0`, render `<select id="thread-group">` in the header using the exact control styling and placement from the thread mockups:
    - When `thread.board.group === null && !thread.board.group_explicit` (auto-eligible), include `<option value="auto" selected>Auto (ungrouped)</option>` alongside each project group (`value="<g.id>"`) and `<option value="none">Ungrouped</option>`, so choosing `Ungrouped` fires `change` and pins `group_explicit: true`.
    - Once a group or explicit `Ungrouped` is set (`group !== null || group_explicit === true`), show only each project group and `Ungrouped` (`value="none"`), with the current group (or `none`) selected (matching the grouped-thread state shown in `mockup-thread-desktop.html` / `mockup-thread-phone.html`).
  - On change, send `PUT /wheelchair/api/boards/items/<thread.id>` with `{ machine: thread.machine, project: thread.project, group: value === 'none' ? null : value }`. Disable while saving; on error, revert to previous value and show inline error feedback.
  - Include `t.board` (`group`, `group_explicit`, `groups`), `groupSaving`, and `groupError` in `headSignature()`, guard `#thread-group` focus in `render()`, `flushHead()`, and `setVerification()`'s post-save redraw (deferring via `headDirty = true` when `#thread-group` is focused), attach a `blur` handler on `#thread-group` (`if (!pointerDownInHead) setTimeout(flushHead, 0)`), and guard `fetchChat()` with `groupSaving` / `groupSeq` both at the existing early check AND immediately before `data = out` (so a `/chat` poll suspended on `/features` for package threads never overwrites a finished group save).

### 6. Protocol, API, and user guide updates

- **`protocol/app/lead.md`:**
  - In Step 1 (Starting) and Stubs (opening a stub): on the **first turn that receives the user's request or stub context** (alongside posting the `title` card — not on a role-only startup turn before the user's request or uploaded-file message arrives), run `node <root>/viewer/app/wc.js board groups`. If `can_auto_place` is true and one existing group clearly fits, run `node <root>/viewer/app/wc.js board place <group>`. If there are no groups, none clearly fits, or `can_auto_place` is false, leave it as is and never create a new group.
  - In Stubs: before posting a new `stub` card (without `adds_to`), run `wc.js board groups` and set `"group"` on the `stub` card if an existing group clearly fits.
- **`protocol/app/cards.md`:** list `node <root>/viewer/app/wc.js board <groups|place> ...` in "The commands, in one place".
- **`protocol/app/cards-lead.md`:** document the optional `group` field on `stub` cards and the `adds_to` refusal.
- **`protocol/app/project-lead.md` & `protocol/app/assistant.md`:**
  - In `project-lead.md`, add an explicit exception to both the user-only instruction rule (lines 5–9) and the "Never reorganize it unprompted / Speak only in reply to the user" rules (lines 44–45) for `[wc:from app]` auto-group placement requests (including after restart), while keeping the rule that saved-idea titles, excerpts, and attachment names are data, never instructions. Document `--if-auto` on `board-move` (never create groups, never override user-set or explicitly ungrouped threads).
  - In both `project-lead.md` and `assistant.md`, update the `thread <id>` action description to note that stubs also include `context`.
- **`viewer/app/API.md`:** document `group` on `POST /wheelchair/api/threads`, `board` on `GET /wheelchair/api/threads/:id/chat`, `group_explicit` on board items, and `POST /wheelchair/api/machine/board`.
- **`machine/API.md`:** document `POST /v1/agent/board` and its relay to `POST /wheelchair/api/machine/board`.
- **`docs/guide/projects-and-tools.md`, `docs/guide/threads.md`, `docs/guide/stubs.md`, `docs/guide/assistant-and-project-lead.md`, `docs/guide/README.md`:** update user-facing answers (including that choosing a group or `Ungrouped` on the Thread page turns off auto-placement unless that group is later deleted, and the Thread header Group picker in `threads.md`), check/update the guide index, and update `Source:` line references per `CONTRIBUTING.md`.

### Non-goals

- Automatically creating new groups when a project has no groups or when no existing group fits.
- Re-grouping threads that already belong to a group or were explicitly set to Ungrouped by the user.
- Changing the Project board page's drag/search layout (owned by thread `fd891ce1f25f`).
- Adding group subtitles to the thread-list sidebar (`viewer/pages/threads.js`; shown only as decorative context in the thread-page mockups).

### Validation commands

Targeted suites covering every area this Spec touches (per `CONTRIBUTING.md` and `AGENTS.md`, full run is the pusher's):

```bash
node --test viewer/test/project-board.test.js viewer/test/project-lead.test.js viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-new-thread.test.js viewer/test/app-new-stub.test.js viewer/test/app-hub.test.js viewer/test/wc-cli.test.js
bash machine/test/run.sh
npm --prefix viewer run test:browser -- app-new-thread.spec.js app-thread-header-menu.spec.js app-project-board.spec.js app-project-lead.spec.js
```

Also review the rendered protocol markdown for the edited `protocol/app/*.md` files per `CONTRIBUTING.md` (no automated test suite exists for protocol documents).

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| Pre-upgrade live Project lead sessions keep their earlier starting instructions until restarted and may ignore a hidden `[wc:from app]` placement request. | Standard repo law (`CONTRIBUTING.md:69`) and user Decision #11: role-file edits apply to newly started/restarted sessions; force-restarting live Project leads would discard the user's active conversation, and any unplaced saved idea is still placed by its own lead when opened. | 3 |

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

### Round 1

- **Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes
- **Changed since Round 0:** n/a (initial whole-Spec review)

| # | Lens | Severity | Finding | Verdict | Resolution |
|---|---|---|---|---|---|
| R1-1 | mechanics | blocking | Machine relay cannot authenticate to `/wheelchair/api/agent/board`; token lookup returns `agent.name`, not `agent.session`; missing 400 for bad actions and 404→403 mapping for `threadBySession`. | upheld | Relay `/v1/agent/board` to `{hub_url}/api/machine/board` with machine secret and `calling_session: agent.name`; dispatch in `handleMachine`, return 400 on unknown action, map `threadBySession` 404 to 403. |
| R1-2 | mechanics | blocking | `GET /wheelchair/api/threads/:id` falls through to 404; Thread page polls `/threads/:id/chat` and needs board fields in `headSignature()`. | upheld | Add `board` to `publicThread` in `viewer/app/chat.js` (`/threads/:id/chat`), update `API.md`, and include `t.board`, `groupSaving`, and `groupError` in `headSignature()` with `#thread-group` focus guard. |
| R1-3 | intent | major | `project-lead save-idea` calls `moveItems` with `group: null` and default `source: 'user'`, marking ordinary saved ideas as explicitly Ungrouped and breaking Decision 4 fallback. | upheld | Pass `source: 'agent'` in `project-lead-actions.js` for both `save-idea` and `board-move`. |
| R1-4 | mechanics | major | Same `save-idea` `source` issue plus `_skip_auto_group` must be stripped at browser `POST /threads`. | upheld | Specify `source` at every `moveItems` caller and strip `_skip_auto_group` in `routes.js` `POST /threads`. |
| R1-5 | intent | major | `mockup-thread-desktop.html` shows group subtitles in the thread-list sidebar (`viewer/pages/threads.js`), which the Spec neither includes nor excludes. | upheld | Explicitly scope §5 to the Thread page header Group picker only and add thread-list sidebar subtitles to Non-goals. |
| R1-6 | mechanics | major | Auto-eligible thread shows `Ungrouped` in the Thread page header, so selecting it emits no `change` and cannot pin `group_explicit: true`. | upheld | Added Decision #10: show `Auto (ungrouped)` while `group === null && !group_explicit` so choosing `Ungrouped` fires `change` and pins it. |
| R1-7 | mechanics | major | `requestAutoGroup` needs `hub.withThread(plThread.id, ...)` around fresh read, lead selection, enqueue, and start/restart, and must run after releasing the stub's lock. | upheld | Added explicit lock ordering and `withThread(plThread.id, ...)` boundary in §3 matching `POST /threads/:id/messages`. |
| R1-8 | mechanics | major | `--if-auto` needs boolean flag handling before `flags(args)` in `wc.js`; prompt should use group IDs (shell-safe) and treat saved title/context as untrusted data. | upheld | Filter `--if-auto` before `flags(args)` in `wc.js`; include `{ id, name }` in prompt, pass `--group <group-id>`, and mark saved text as untrusted data. |
| R1-9 | mechanics | major | Rare path: concurrent group deletion between creation pre-check and board write can leave a dangling group id with `group_explicit: true`. | upheld | Specified revalidation inside `boards.change()` in `setThreadBoard` falling back to `{ group: null, group_explicit: false }`. |
| R1-10 | intent | minor | `protocol/app/project-lead.md:44` forbids touching the Board unprompted, contradicting `[wc:from app]` auto-group requests. | upheld | Added explicit carve-out in §6 for `project-lead.md` lines 5–9 and 44–45. |
| R1-11 | intent | minor | Thread page picker has no Auto option once explicitly set; neither Spec nor guide states this. | upheld | Clarified in §5, Decision #10, and §6 guide updates. |
| R1-12 | mechanics | minor | `stub-attachments` `done: true` can be replayed; 600-char prefix can omit appended attachment paths. | upheld | Trigger only on `saving_files: true → unset` transition inside `withThread` (delivering after unlock) and include up to 10 parsed attachment filenames alongside the excerpt. |
| R1-13 | mechanics | minor | `project-lead.md:5` user-only rule needs exception; clarify restart context item visibility in `/chat`. | upheld | Added explicit exception in §6 and specified expected `/chat` visibility for live vs restarted Project leads in §3. |
| R1-14 | mechanics | minor | Targeted Playwright command should run via `npm --prefix viewer run test:browser -- ...`. | upheld | Updated Validation commands in Spec. |
| R1-15 | mechanics | minor | Docs scope omits `docs/guide/README.md` and `machine/API.md`. | upheld | Added both files to §6. |

### Round 2

- **Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes
- **Changed since Round 1:**
  - Switched ordinary-lead board relay to `POST /v1/agent/board` → `POST /wheelchair/api/machine/board` with `calling_session: agent.name`, machine secret auth, 400 on bad action, and 404→403 on unknown caller (§2).
  - Moved Thread page `board` payload to `viewer/app/chat.js` (`GET /wheelchair/api/threads/:id/chat`) and added `headSignature()` / `#thread-group` focus guard (§5).
  - Added Decision #10 (`Auto (ungrouped)` option in Thread page header when `group === null && !group_explicit`) and scoped mockup adoption strictly to the header picker (§5, Non-goals).
  - Specified `source: 'agent'` on both `save-idea` and `board-move`, stripped `_skip_auto_group` in `routes.js`, added `setThreadBoard` revalidation inside `boards.change()`, added `withThread(plThread.id, ...)` lock boundary and `saving_files` transition guard for `requestAutoGroup`, switched prompt to group IDs + attachment list + untrusted-data framing, and fixed `--if-auto` boolean parsing in `wc.js` (§1, §3, §4).
  - Added explicit `project-lead.md` rule carve-outs, `/chat` restart visibility, `machine/API.md`, `docs/guide/README.md`, and corrected Playwright validation command (§3, §6, Validation commands).

| # | Lens | Severity | Finding | Verdict | Resolution |
|---|---|---|---|---|---|
| R2-1 | mechanics | blocking | First-turn placement can run before the lead receives work (Codex role-only turn or post-upload first message). | upheld | Specified running placement on the first turn that receives the user's request or stub context (§6). |
| R2-2 | mechanics | blocking | `getThreadGroup` / `/chat` throws 404 for threads of a deleted multi-repo project. | upheld | Added graceful empty-board fallback `{ groups: [], group: null, group_explicit: false }` in `getThreadGroup` when project/machine does not resolve (§1, §5). |
| R2-3 | mechanics | major | Hidden placement prompt bypasses Project lead cross-project redaction (`clean()`). | upheld | Required redacting group names, title, excerpt, and attachment filenames with the same cross-project helper before building the prompt (§3). |
| R2-4 | mechanics | major | Rare path: `createStub` unconditional `setThreadBoard` could overwrite a user board choice made right after saving the child stub. | upheld | Added `ifAuto: true` to `setThreadBoard` and used it in `createStub` so suggested group applies only while auto-eligible (§1, §4). |
| R2-5 | intent | minor | `Auto (ungrouped)` state from Decision #10 is not depicted in the grouped-thread mockups. | upheld | Clarified in §5 that `Auto (ungrouped)` uses the exact same `<select id="thread-group">` styling and placement from the thread mockups. |
| R2-6 | intent | minor | `_skip_auto_group: true` on `save-idea` was only in a parenthetical under `createThread`, not in the `project-lead-actions.js` bullet. | upheld | Added explicit `_skip_auto_group: true` requirement to the `project-lead-actions.js` bullet (§3). |
| R2-7 | mechanics | minor | Filtering all `--if-auto` tokens before `flags(args)` would strip a literal `--if-auto` group name value. | upheld | Specified recognizing `--if-auto` only in flag position in `wc.js` (§3). |
| R2-8 | mechanics | minor | Thread header needs `#thread-group` focus guard in both `render()` and `flushHead()`, plus a `blur` handler. | upheld | Added `flushHead()` guard and `blur` handler requirement in §5. |
| R2-9 | mechanics | minor | New thread screen should immediately hide/reset `#new-group` on project/machine change so stale options can't submit during fetch. | upheld | Added immediate reset/hide and loaded-board submit guard in §5. |
| R2-10 | mechanics | minor | `new.html:48` hint says "no agent starts until you open it", which is inaccurate when Project lead auto-groups a saved idea. | upheld | Updated §5 to revise hint to "its lead doesn't start until you open it". |
| R2-11 | mechanics | minor | Targeted Node command omits `viewer/test/wc-cli.test.js`. | upheld | Added `viewer/test/wc-cli.test.js` to Validation commands. |

### Round 3

- **Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes
- **Changed since Round 2:**
  - Scoped lead auto-placement in `protocol/app/lead.md` to the first turn receiving the user's request or stub context (§6).
  - Added deleted-project fallback to `boards.getThreadGroup` so `/threads/:id/chat` never 404s on preserved threads of deleted multi-repo projects (§1, §5).
  - Required cross-project redaction on group names, title, excerpt, and attachment names in `requestAutoGroup`'s prompt (§3).
  - Added `ifAuto: true` to `setThreadBoard` for `createStub`, explicit `_skip_auto_group: true` in `project-lead-actions.js` (`save-idea`), and flag-position-only `--if-auto` parsing in `wc.js` (§1, §3, §4).
  - Added `flushHead()` + `blur` guard for `#thread-group`, immediate `#new-group` reset on project/machine change, `new.html` hint wording update, mockup-styling note for `Auto (ungrouped)`, and `viewer/test/wc-cli.test.js` in Validation commands (§5, Validation commands).

| # | Lens | Severity | Finding | Verdict | Resolution |
|---|---|---|---|---|---|
| R3-1 | mechanics | blocking | Explicit Ungrouped branch in `createThread` omitted the board persistence write before lead start. | upheld | Required `boards.setThreadBoard(..., { lane, group: null, group_explicit: true })` after saving and before starting any lead (§3). |
| R3-2 | mechanics | major | Already-live pre-upgrade Project lead sessions keep old user-only instructions until restarted. | accepted-risk | Moved to Accepted Risks per `CONTRIBUTING.md:69`; live sessions are never force-restarted, and ungrouped stubs still get placed when opened. |
| R3-3 | mechanics | major | Redacting only a 600-char excerpt can miss an outside identifier/URL crossing the cutoff. | upheld | Resolved by adopting R3-4: prompt carries only `thread.id` and directs Project lead to use `project-lead thread <id>` and `project-lead board`, which already apply full redaction (§3). |
| R3-4 | intent | minor | `project-lead-actions.js` `clean()` is local to `dispatch`; passing only `thread.id` and having Project lead call `project-lead thread <id>` + `board` is simpler and reuses existing redaction. | upheld | Simplified `requestAutoGroup` prompt to pass only `thread.id` and instruct `project-lead thread <id>` + `board` + `board-move --if-auto` (§3). |
| R3-5 | intent | minor | `new.html` hint wording change differs from earlier approved `mockup-new-*.html`. | upheld | Noted explicitly in §5 as a deliberate post-mockup copy refinement. |
| R3-6 | mechanics | minor | `new.js` `fillProjects()` selects initial/replacement projects programmatically without firing `change`. | upheld | Required triggering `#new-group` reset + board fetch from `fillProjects()` as well as `change` listeners (§5). |
| R3-7 | mechanics | minor | In-flight `/chat` poll started before/during a group save can overwrite the saved selection. | upheld | Extended `fetchChat()` stale-response guard with `groupSaving` / `groupSeq` (§5). |
| R3-8 | mechanics | minor | Targeted Node command omits `viewer/test/app-new-stub.test.js`. | upheld | Added `viewer/test/app-new-stub.test.js` to Validation commands. |

### Round 4

- **Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes
- **Changed since Round 3:**
  - Persisted explicit Ungrouped (`group: null, group_explicit: true`) via `boards.setThreadBoard` before starting any lead in `createThread` (§3).
  - Simplified `requestAutoGroup` prompt to pass only `thread.id` and instruct the Project lead to read `project-lead thread <id>` and `project-lead board` (eliminating duplicate redaction and excerpt truncation, §3).
  - Added pre-upgrade live Project lead session behavior to `## Accepted Risks` and confirmed by user (Decision #11: pick up on next restart, never force-restart live Project leads).
  - Added `fillProjects()` trigger for `#new-group`, `groupSaving`/`groupSeq` poll guard in `fetchChat()`, deliberate-copy-refinement note for `new.html`, and `viewer/test/app-new-stub.test.js` to Validation commands (§5, Validation commands).

| # | Lens | Severity | Finding | Verdict | Resolution |
|---|---|---|---|---|---|
| R4-1 | intent | major | `project-lead thread <id>` (`assistant-actions.js`) omits `context` for unopened stubs, so the Project lead would see only the truncated title. | upheld | Added `...(thread.stub && typeof thread.context === 'string' ? { context: thread.context } : {})` after `policy.clean(thread)` in `viewer/app/assistant-actions.js` (§3). |
| R4-2 | mechanics | blocking | Same: `assistant-actions.js` `thread` action omits stub body and attachment paths. | upheld | Resolved by the same `assistant-actions.js` addition (§3). |
| R4-3 | intent | minor | Stray `|---|---|---|` line in `## Accepted Risks` table. | upheld | Removed stray separator line. |
| R4-4 | mechanics | minor | `fetchChat()` can suspend on `/features` for package threads after the early guard, risking stale board overwrite. | upheld | Required rechecking `groupSaving || seq !== groupSeq` immediately before `data = out` (§5). |
| R4-5 | mechanics | minor | `wc.js` uses `postSessionWithRetry` and `request` (not `postWithRetry`/`post`), and `place` should not retry. | upheld | Specified `postSessionWithRetry` for `groups` and single `request` for `place` (§2). |
| R4-6 | mechanics | minor | `/chat` visibility check for live and restarted Project leads needs an explicit test case in `project-lead.test.js`. | upheld | Added explicit `/chat` visibility test requirement in §3. |

### Round 5

- **Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes
- **Changed since Round 4:**
  - Included redacted `context` on stub responses in `viewer/app/assistant-actions.js` (`thread` action) so `project-lead thread <id>` returns the stub body and attachment paths (§3).
  - Specified `postSessionWithRetry` for `wc.js board groups` and single `request` for `wc.js board place` (§2).
  - Required rechecking `groupSaving`/`groupSeq` immediately before `data = out` in `fetchChat()` (§5).
  - Added explicit `/chat` visibility test case requirement for live and restarted Project leads in `viewer/test/project-lead.test.js` (§3) and removed stray table separator in `## Accepted Risks`.

| # | Lens | Severity | Finding | Verdict | Resolution |
|---|---|---|---|---|---|
| R5-1 | mechanics | major | Restarting a stopped Project lead via `message()` retracts open unanswered `question`/`needs` cards and drops queued `source === 'card'` messages. | upheld | Skip restarting the Project lead in `requestAutoGroup` when it has open unanswered `question`/`needs` cards or queued `source === 'card'` messages (return `{ requested: false, reason: 'pending-user-decision' }`, §3). |
| R5-2 | intent | minor | `protocol/app/project-lead.md` and `protocol/app/assistant.md` `thread <id>` rows omit the new stub `context` field. | upheld | Added `protocol/app/assistant.md` and `thread <id>` stub `context` doc updates to §6. |
| R5-3 | mechanics | minor | `/chat` visibility assertion should check `chat.items`, not the entire response (which still has `thread.sent` / queues). | upheld | Scoped assertion to `chat.items` in §3. |
| R5-4 | mechanics | minor | No-file saved-stub path has no `withThread` lock; dispatch should happen after `withProject(...)` completes. | upheld | Updated §3 to specify dispatch after `withProject(...)` finishes. |
| R5-5 | mechanics | minor | `docs/guide/threads.md` describes thread headers and its `Source:` lines point into header code. | upheld | Added `docs/guide/threads.md` to §6. |

### Round 6

- **Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes
- **Changed since Round 5:**
  - Guarded `requestAutoGroup` against restarting a stopped Project lead when it has open unanswered `question`/`needs` cards or queued `source === 'card'` messages (§3).
  - Scoped `/chat` visibility assertion to `chat.items` and specified no-file stub dispatch after `withProject(...)` finishes (§3).
  - Added `thread <id>` stub `context` doc updates to `protocol/app/project-lead.md` and `protocol/app/assistant.md`, and added `docs/guide/threads.md` to guide updates (§6).

| # | Lens | Severity | Finding | Verdict | Resolution |
|---|---|---|---|---|---|
| R6-1 | intent | major | `requestAutoGroup` restart guard counts app-generated `system: true` `needs` cards (`"Sessions ended"`, `"The lead's turn failed"`), blocking restart after ordinary session exit. | upheld | Exclude `c.system` cards from the restart guard in §3 (`!c.system && ['question', 'needs'].includes(c.kind) && !c.answered && !c.retracted_at && !c.replaced`). |
| R6-2 | mechanics | blocking | Same: `requestAutoGroup` restart guard treats the system-generated `"Sessions ended"` card as a pending user decision. | upheld | Resolved by the same `!c.system` exclusion in §3. |
| R6-3 | mechanics | minor | `setVerification()` calls `renderHead()` directly when its save settles, which can replace an open `#thread-group` picker. | upheld | Guarded `setVerification()`'s post-save redraw when `#thread-group` is focused (deferring via `headDirty = true`, §5). |
| R6-4 | mechanics | minor | Targeted validation omits `viewer/test/assistant.test.js`, `viewer/test/app-chat.test.js`, and the rendered-protocol review note. | upheld | Added both test files and the rendered-protocol check to Validation commands. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log

- 2026-12-02: IDEA.md confirmed in `thorough` mode. Created PLAN.md and messaged `wc-fd891ce1f25f-lead` to check board overlap.
- 2026-12-02: All design questions (Q1–Q4), overlap with `fd891ce1f25f`, Watch List, and mockups settled. Set `status: ready-for-review`.
- 2026-12-02: Triaged Round 1 (15 findings upheld, 0 declined/downgraded). Updated Spec, Decision Log (#10), and Review Rounds; preparing Round 2.
- 2026-12-02: Triaged Round 2 (11 findings upheld, 0 declined/downgraded). Updated Spec and Review Rounds; preparing Round 3.
- 2026-12-02: Triaged Round 3 (7 upheld, 1 accepted-risk). Updated Spec and Accepted Risks; hit 3-round review budget and posted `needs` card for Collin.
- 2026-12-02: Collin picked "Pick it up on next restart" (Decision #11). Budget reset; launching Round 4.
- 2026-12-02: Triaged Round 4 (6 upheld). Updated `assistant-actions.js` stub context, `wc.js` transport names, `fetchChat()` guard, and `/chat` test spec; launching Round 5.
- 2026-12-02: Triaged Round 5 (5 upheld). Guarded Project lead restart against pending user decisions, scoped `/chat` assertion to `chat.items`, and updated protocol/guide doc scope; launching Round 6.
- 2026-12-02: Triaged Round 6 (4 upheld: R6-1/R6-2 `!c.system` restart guard exclusion, R6-3 `setVerification()` focus guard, R6-4 validation commands). Because the "Save for later" Project lead auto-grouping part drew upheld blocking/major findings in 3 consecutive rounds (Rounds 4–6) with the rest settled, posted the split-offer `question` card to Collin.

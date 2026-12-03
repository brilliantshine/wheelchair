---
slug: auto-group-threads
status: implementing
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
| 12 | Split off background Project lead auto-grouping on "Save for later" into follow-up stub "Project lead auto-grouping for Save for later" (stub card `18cdcc25-e656-4e94-b92b-0f90dd76042a`), superseding Decisions #5, #8, and #11 for this thread. | User chose "Split it off" so the settled core (New thread and Thread page Group pickers, lead auto-placement on start/open, and agent-created stub card grouping) can ship first while background Project lead placement gets its own follow-up thread. | idea-change |

## Spec

```mermaid
flowchart TD
  A["New thread, opened stub, or lead restart"] --> B{"User picked a group or explicit Ungrouped?"}
  B -- yes --> C["Save choice and pin group_explicit"]
  C --> D["Skip auto-placement"]
  B -- no --> E["Lead runs board groups on its first working turn"]
  E --> F{"Project has groups and thread is still auto-eligible?"}
  F -- no --> G["Leave thread as is"]
  F -- yes --> H{"One existing group clearly fits?"}
  H -- yes --> I["Place thread into that group (group_explicit stays false)"]
  H -- no --> G
```

### Mockups

- `docs/plans/auto-group-threads/artifacts/mockup-new-desktop.html` — New thread screen with Group picker (Auto selected), 1280×800
- `docs/plans/auto-group-threads/artifacts/mockup-new-phone.html` — New thread screen with Group picker (Auto selected), 390×844
- `docs/plans/auto-group-threads/artifacts/mockup-thread-desktop.html` — Thread page header with Group picker (Board & Groups selected), 1280×800
- `docs/plans/auto-group-threads/artifacts/mockup-thread-phone.html` — Thread page header with Group picker (Board & Groups selected), 390×844

### 1. Board state and explicit placement (`viewer/app/boards.js`)

- Extend each item in `boards.json` (`projects[identityKey].items[threadId]`) with an optional boolean `group_explicit` (absent or `false` for existing entries and auto-placed/unplaced threads; `true` when explicitly chosen by the user, including explicit Ungrouped).
- `getBoard(hub, { machine, project })`: include `group_explicit: Boolean(stored?.group_explicit)` on every returned item.
- Add `getThreadGroup(hub, thread)`: resolves the thread's project board without scanning all threads and returns `{ groups: board.groups, group: validGroup(board, stored?.group), group_explicit: Boolean(stored?.group_explicit) }`. If the thread's project or machine no longer resolves (for example, a deleted multi-repo project whose threads are preserved), return `{ groups: [], group: null, group_explicit: false }` instead of throwing 404.
- `moveItems(hub, { machine, project, moves, allowedIds })`:
  - When a move omits `group` (lane-only move), preserve both `existing?.group` (validated via `validGroup`) and `Boolean(existing?.group_explicit)`.
  - When a move includes `group`: apply `group` (`null` for `null`/`''`/`'none'`, else resolved group id; 404 `group not found` if unknown) and set `group_explicit: true` (every `moveItems` caller that passes `group` is a user-requested choice).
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

### 3. Thread creation and Project lead save-idea (`viewer/app/threads.js`, `viewer/app/project-lead-actions.js`)

- **`threads.createThread(hub, input)`:**
  - Accept optional `input.group`:
    - `undefined` or `'auto'`: auto mode (no explicit placement).
    - `null`, `''`, or `'none'`: explicit Ungrouped; after saving the thread and **before starting any lead**, write `{ lane: input._initial_lane || defaultLane(thread), group: null, group_explicit: true }` via `boards.setThreadBoard(...)`.
    - Any other string: validate BEFORE saving the thread that the group exists on that project's board (404 `group not found` if not); after saving the thread and **before starting any lead**, write `{ lane: input._initial_lane || defaultLane(thread), group: resolved.id, group_explicit: true }` via `boards.setThreadBoard(...)` (which revalidates inside `boards.change` and falls back to `{ group: null, group_explicit: false }` if the group was concurrently deleted).
  - For "Save for later" (`isStub === true`) in auto mode (`input.group` is `undefined` or `'auto'`), leave the stub ungrouped (`group: null, group_explicit: false`); its own lead will place it when opened. (Background Project lead auto-grouping on "Save for later" was split into follow-up stub `18cdcc25-e656-4e94-b92b-0f90dd76042a`.)
- **`project-lead-actions.js`:**
  - `board-move` stays unchanged (calls `boards.moveItems` with `group` when provided, setting `group_explicit: true` for user-requested moves including `--group none`).
  - In `save-idea`, omit `group` from the `boards.moveItems` move object when `input.group === undefined` (`moves: [{ thread: thread.id, lane, ...(input.group !== undefined ? { group } : {}) }]`), so a lane-only write preserves `group_explicit: false` (and any concurrent choice) when `--group` is omitted, while `save-idea --group <name|none>` sets `group_explicit: true`.

### 4. Agent-created stubs (`viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/threads.js`)

- **`viewer/app/card.js`:** add optional `group` field to `stub` card spec (`optional(text)` with trimmed length 1–60, not `'none'`/`'ungrouped'`). Refuse `group` when `adds_to` is present (`"group cannot be used with adds_to"`).
- **`viewer/app/cards.js` & `viewer/app/threads.js` (`createStub`):**
  - When `card.group` is present (and `!card.adds_to`), validate that `card.group` resolves to an existing group on the parent project's board BEFORE creating the child thread (throw 422 `no such group` if not found).
  - After saving the child stub, write `{ lane: 'up_next', group: resolved.id, group_explicit: false, ifAuto: true }` via `boards.setThreadBoard(...)` (so inside `boards.change`, it only sets the suggested group if the child is still auto-eligible and the group still exists, never overwriting a user choice made in between).
  - If `card.group` is omitted, keep existing behavior (`lane: 'up_next'`, `group: null`, `group_explicit: false`); when the user later opens that stub, its own lead will run `wc.js board groups` and place it if a group fits.

### 5. UI: New thread screen and Thread page header

- **New thread screen (`viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/new.js`):**
  - Match `mockup-new-desktop.html` and `mockup-new-phone.html`.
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
  - Include `t.board` (`group`, `group_explicit`, `groups`), `groupSaving`, and `groupError` in `headSignature()`, guard `#thread-group` focus in `render()`, `flushHead()`, `setVerification()`'s post-save redraw, `setMenuOpen(false)`'s Archive/Export confirmation redraw (setting `headDirty = true` without returning early before removing `menu-open` and updating `aria-expanded`), and the Export completion handler's `renderHead()` call (deferring via `headDirty = true` when `#thread-group` is focused), attach a `blur` handler on `#thread-group` (`if (!pointerDownInHead) setTimeout(flushHead, 0)`), and guard `fetchChat()` with `groupSaving` / `groupSeq` and `verifySaving` / `verifySeq` both at the existing early check AND immediately before `data = out` (so a `/chat` poll suspended on `/features` for package threads never overwrites a finished group or verification save).

### 6. Protocol, API, and user guide updates

- **`protocol/app/lead.md`:**
  - In Step 1 (Starting) and Stubs (opening a stub): on **every lead session's first working turn** — the first turn that receives the user's request, stub context, or `[wc:context restart]` / `[wc:context import]` carrying work context (and never on a role-only startup turn before the user's request or uploaded-file message arrives) — run `node <root>/viewer/app/wc.js board groups`. If `can_auto_place` is true and one existing group clearly fits, run `node <root>/viewer/app/wc.js board place <group>`. If there are no groups, none clearly fits, or `can_auto_place` is false, leave it as is and never create a new group. Placement is independent of posting a `title` card (for stubs, keep the existing rule that a stub's lead only renames when the stub's title no longer fits). Because `can_auto_place` is enforced by the hub, running this check on a restarted session is a safe no-op if the thread is already placed or explicitly Ungrouped, and catches threads whose earlier lead ended before placing them.
  - In Stubs: before posting a new `stub` card (without `adds_to`), run `wc.js board groups` and set `"group"` on the `stub` card if an existing group clearly fits.
- **`protocol/app/cards.md`:** list `node <root>/viewer/app/wc.js board <groups|place> ...` in "The commands, in one place".
- **`protocol/app/cards-lead.md`:** document the optional `group` field on `stub` cards and the `adds_to` refusal.
- **`protocol/app/project-lead.md`:** add one clause each to the `board-move` and `save-idea` command-table rows noting that `--group none` pins explicit Ungrouped and turns off auto-placement, while omitting `--group` on `save-idea` leaves the stub eligible for auto-placement when opened.
- **`viewer/app/API.md`:** document `group` on `POST /wheelchair/api/threads`, `board` on `GET /wheelchair/api/threads/:id/chat`, `group_explicit` on board items, and `POST /wheelchair/api/machine/board`.
- **`machine/API.md`:** document `POST /v1/agent/board` and its relay to `POST /wheelchair/api/machine/board`.
- **`docs/guide/projects-and-tools.md`, `docs/guide/threads.md`, `docs/guide/stubs.md`, `docs/guide/README.md`:** update user-facing answers (including that choosing a group or `Ungrouped` on the Thread page turns off auto-placement unless that group is later deleted, and the Thread header Group picker in `threads.md`), check/update the guide index, and update `Source:` line references per `CONTRIBUTING.md`.

### Non-goals

- Automatically creating new groups when a project has no groups or when no existing group fits.
- Re-grouping threads that already belong to a group or were explicitly set to Ungrouped by the user.
- Changing the Project board page's drag/search layout (owned by thread `fd891ce1f25f`).
- Adding group subtitles to the thread-list sidebar (`viewer/pages/threads.js`; shown only as decorative context in the thread-page mockups).
- Background Project lead auto-grouping on "Save for later" (split into follow-up stub "Project lead auto-grouping for Save for later", stub card `18cdcc25-e656-4e94-b92b-0f90dd76042a`).

### Validation commands

Targeted suites covering every area this Spec touches (per `CONTRIBUTING.md` and `AGENTS.md`, full run is the pusher's):

```bash
node --test viewer/test/project-board.test.js viewer/test/project-lead.test.js viewer/test/app-chat.test.js viewer/test/app-new-thread.test.js viewer/test/app-new-stub.test.js viewer/test/app-hub.test.js viewer/test/wc-cli.test.js viewer/test/protocol-rules.test.js
bash machine/test/run.sh machine/test/board-relay.test.js machine/test/project-lead.test.js
npm --prefix viewer run test:browser -- app-new-thread.spec.js app-thread-header-menu.spec.js app-project-board.spec.js
```

Include regression tests covering: explicit Ungrouped surviving stub open, Auto "Save for later" staying auto-eligible both with and without attachments, `project-lead` `board-move` (`--group none` setting `group_explicit: true`) and `save-idea` explicitly comparing omitted `--group` (`group_explicit: false`) against `--group none` (`group_explicit: true`), Verification save and Export completion preserving `#thread-group` focus (with the phone menu closing cleanly), and the machine `/v1/agent/board` relay in `machine/test/board-relay.test.js`. Also review the rendered markdown for the edited `protocol/app/*.md` files and confirm each stage still produces the input the next stage expects (per `CONTRIBUTING.md`).

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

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

### Round 7

- **Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes
- **Changed since Round 6:**
  - Split off background Project lead auto-grouping on "Save for later" into follow-up stub `18cdcc25-e656-4e94-b92b-0f90dd76042a` per user Decision #12 (`source: idea-change`), updating `IDEA.md` (What, What good looks like, Not doing, Constraints) and `PLAN.md` (§1, §3, §5, §6, Non-goals, Validation commands, Accepted Risks).
  - Removed `ifAuto` from `moveItems`, `_skip_auto_group`, `requestAutoGroup`, `stub-attachments` trigger, `assistant-actions.js` stub `context`, `--if-auto` in `wc.js`, `new.html` hint wording change, and `project-lead.md`/`assistant.md`/`assistant-and-project-lead.md` edits while keeping `source: 'agent'` in `project-lead-actions.js` (`board-move` and `save-idea`).

| # | Lens | Severity | Finding | Verdict | Resolution |
|---|---|---|---|---|---|
| R7-1 | intent | major | After the split, Project lead only moves board items on user request, so `board-move` and explicit `save-idea --group none` should use `source: 'user'` (`group_explicit: true`), with `source: 'agent'` only when `save-idea` omits `--group`. | upheld | Updated §1 and §3 so `board-move` keeps default `source: 'user'` and `save-idea` passes `source: 'agent'` only when `input.group === undefined`. |
| R7-2 | intent | minor | Decision Log rows #5, #8, #11 have no inline note pointing to #12. | declined | Decision Log is strictly append-only ("never an edit"); Decision #12 already states it supersedes #5, #8, and #11 for this thread. |
| R7-3 | mechanics | minor | Clarify first-open placement in `protocol/app/lead.md` when an unopened stub (including agent-created stubs) is started via `[wc:context restart]` / `restart`. | upheld | Added `[wc:context restart]` / `restart` stub-open case to §6 (`protocol/app/lead.md`). |
| R7-4 | mechanics | minor | `setMenuOpen(false)` Archive/Export confirmation redraw calls `renderHead()` directly and can replace a focused `#thread-group`. | upheld | Added `setMenuOpen(false)` confirmation redraw to the `#thread-group` focus guard in §5. |
| R7-5 | mechanics | minor | Recheck `verifySaving`/`verifySeq` alongside `groupSaving`/`groupSeq` immediately before `data = out` in `fetchChat()`. | upheld | Extended the pre-assignment `fetchChat()` guard in §5 to check both group and verification sequence/saving state. |
| R7-6 | mechanics | minor | Name key regression assertions (explicit Ungrouped surviving open, Auto Save-for-later with/without attachments, Verification save preserving Group focus). | upheld | Added explicit regression test expectations to Validation commands. |
| R7-7 | mechanics | minor | Include `viewer/test/protocol-rules.test.js` in targeted validation and refine the rendered-protocol review note. | upheld | Added `viewer/test/protocol-rules.test.js` and updated the rendered-protocol note in Validation commands. |

### Round 8

- **Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes
- **Changed since Round 7:**
  - Kept `project-lead board-move` on default `source: 'user'` and scoped `source: 'agent'` in `project-lead save-idea` to `input.group === undefined` only (§1, §3).
  - Clarified `[wc:context restart]` stub-open placement in `protocol/app/lead.md` (§6), added `setMenuOpen(false)` and `verifySaving`/`verifySeq` guards in `viewer/pages/thread.js` (§5), and added `viewer/test/protocol-rules.test.js` + regression assertions to Validation commands.

| # | Lens | Severity | Finding | Verdict | Resolution |
|---|---|---|---|---|---|
| R8-1 | intent | minor | `protocol/app/project-lead.md` command table (`board-move`, `save-idea`) should note `--group none` pins explicit Ungrouped while omitting `--group` on `save-idea` leaves auto-placement eligible. | upheld | Added one-clause `project-lead.md` table update to §6. |
| R8-2 | mechanics | blocking | Distinguishing first delivery vs later restart on `[wc:context restart]` with `stub_summary` is fragile. | upheld | Simplified §6 (`protocol/app/lead.md`): run `wc.js board groups` on the first turn of a lead session receiving the user's request or `[wc:context restart]` with `stub_summary`; `can_auto_place` is hub-enforced, so a later restart is a safe no-op if already placed or explicitly Ungrouped. |
| R8-3 | mechanics | major | Tying placement to posting a `title` card conflicts with keeping a stub's existing title while it still fits. | upheld | Decoupled placement from posting a `title` card in §6 (`protocol/app/lead.md`). |
| R8-4 | mechanics | major | Rare path: `save-idea` with omitted `--group` still passing `group: null` could overwrite a concurrent choice; omitting `group` from the move makes it lane-only and removes the need for `source: 'agent'`. | upheld | Simplified §1 and §3: removed `source` from `moveItems` altogether and had `save-idea` omit `group` from the move when `input.group === undefined` (lane-only write preserves `group_explicit: false` and any concurrent choice). |
| R8-5 | mechanics | minor | `setMenuOpen(false)` should still clear `menu-open` and `aria-expanded` when deferring `renderHead()` for a focused `#thread-group`. | upheld | Clarified in §5 to set `headDirty = true` without returning early before removing `menu-open` and updating `aria-expanded`. |
| R8-6 | mechanics | minor | `project-lead.test.js` regression should explicitly compare omitted `--group` (`group_explicit: false`) against `--group none` (`group_explicit: true`). | upheld | Updated Validation commands regression note. |

### Round 9

- **Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes
- **Changed since Round 8:**
  - Simplified `boards.moveItems` by removing `source` (every `moveItems` call that includes `group` sets `group_explicit: true`), and had `project-lead save-idea` omit `group` from its move when `input.group === undefined` (§1, §3).
  - Simplified `protocol/app/lead.md` placement rule so it runs on the first turn of a lead session receiving the user's request or `[wc:context restart]` with `stub_summary` (decoupled from `title` card, hub-enforced `can_auto_place` makes restarts idempotent) and added the `board-move`/`save-idea` `--group none` clause to `protocol/app/project-lead.md` (§6).
  - Clarified `setMenuOpen(false)` menu-close state update when `#thread-group` is focused (§5) and tightened the `project-lead.test.js` `--group` omission vs `none` assertion note (Validation commands).

| # | Lens | Severity | Finding | Verdict | Resolution |
|---|---|---|---|---|---|
| R9-1 | intent | minor | Scoping restart placement specifically to `stub_summary` creates an asymmetry between stub-origin and ordinary threads; simpler to run on every lead session's first working turn (restarts included). | upheld | Unified §6 (`protocol/app/lead.md`) to run on every lead session's first working turn (user request, stub context, or `[wc:context restart]`/`[wc:context import]` with work context), gated by `can_auto_place`. |
| R9-2 | mechanics | minor | Export completion handler in `viewer/pages/thread.js:489` calls `renderHead()` unconditionally and can close a focused `#thread-group`. | upheld | Added Export completion handler's `renderHead()` to the `#thread-group` focus guard in §5 and regression test note. |
| R9-3 | mechanics | minor | Ordinary thread whose first lead died before placing gets its request in `recent_messages` without `stub_summary` on restart. | upheld | Resolved by the same §6 unification (every lead session's first working turn, restarts included). |
| R9-4 | mechanics | minor | `bash machine/test/run.sh` with no arguments runs the whole machine suite instead of targeting the board relay test. | upheld | Scoped Validation commands to `bash machine/test/run.sh machine/test/board-relay.test.js machine/test/project-lead.test.js`. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|
| T1 | Spec §1: Board state & explicit group placement (`group_explicit`, `getThreadGroup`, `placeThreadIfAuto`, `setThreadBoard`, `moveItems`, `setThreadLane`, `deleteGroup`) | `viewer/app/boards.js`, `viewer/test/project-board.test.js` | standard / gpt-6.1-terra | `wc-11c3c30baf51-worker` | `node --test viewer/test/project-board.test.js` | done |
| T2 | Spec §2: Ordinary lead board surface (`wc.js board`, machine `/v1/agent/board` relay, hub `/api/machine/board`) | `viewer/app/wc.js`, `machine/service.js`, `machine/AGENTS.md`, `viewer/app/routes.js`, `viewer/test/wc-cli.test.js`, `machine/test/board-relay.test.js`, `viewer/test/app-hub.test.js` | standard / gpt-6.1-terra | `wc-11c3c30baf51-worker-3` | `node --test viewer/test/wc-cli.test.js viewer/test/app-hub.test.js && bash machine/test/run.sh machine/test/board-relay.test.js machine/test/project-lead.test.js` | done |
| T3 | Spec §3 & §4: Thread creation `group`, Project lead `save-idea` lane-only omit, agent `stub` card `group` | `viewer/app/threads.js`, `viewer/app/project-lead-actions.js`, `viewer/app/card.js`, `viewer/app/cards.js`, `viewer/test/app-new-thread.test.js`, `viewer/test/app-new-stub.test.js`, `viewer/test/project-lead.test.js` | standard / gpt-6.1-terra (brief retry) | `wc-11c3c30baf51-worker-7` | `node --test viewer/test/app-new-thread.test.js viewer/test/app-new-stub.test.js viewer/test/project-lead.test.js` | done |
| T4 | Spec §5: New thread screen Group picker (desktop & phone mockups) | `viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/new.js`, `viewer/test/app-new-thread.spec.js` | standard / gpt-6.1-terra | `wc-11c3c30baf51-worker-8` | `npm --prefix viewer run test:browser -- app-new-thread.spec.js` | done |
| T5 | Spec §5: Thread page header Group picker & `/chat` board payload (desktop & phone mockups) | `viewer/app/chat.js`, `viewer/pages/thread.html`, `viewer/pages/thread.css`, `viewer/pages/thread.js`, `viewer/test/app-chat.test.js`, `viewer/test/app-thread-header-menu.spec.js` | standard / gpt-6.1-terra (brief retry) | `wc-11c3c30baf51-worker-6` | `node --test viewer/test/app-chat.test.js && npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js` | done |
| T6 | Spec §6: Protocol and API docs (`lead.md`, `cards.md`, `cards-lead.md`, `project-lead.md`, `viewer/app/API.md`, `machine/API.md`) | `protocol/app/lead.md`, `protocol/app/cards.md`, `protocol/app/cards-lead.md`, `protocol/app/project-lead.md`, `viewer/app/API.md`, `machine/API.md` | standard / gpt-6.1-terra | `wc-11c3c30baf51-worker-2` | `node --test viewer/test/protocol-rules.test.js` | done |
| T7 | Spec §6: User guide updates and script-driven `Source:` line remap (`docs/guide/`) | `docs/guide/projects-and-tools.md`, `docs/guide/threads.md`, `docs/guide/stubs.md`, `docs/guide/README.md` | standard / gpt-6.1-terra | `wc-11c3c30baf51-worker-9` | Script-driven difflib `Source:` verification against merge-base | done |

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
- 2026-12-02: Collin chose "Split it off". Posted follow-up stub card `18cdcc25-e656-4e94-b92b-0f90dd76042a`, updated `IDEA.md` and `PLAN.md` (Decision #12, `source: idea-change`), and launching Round 7 on the tightened Spec.
- 2026-12-02: Triaged Round 7 (6 upheld, 1 declined). Updated `project-lead-actions.js` `source` rule, `lead.md` `[wc:context restart]` stub-open note, `thread.js` menu/verify guards, and validation commands; launching Round 8.
- 2026-12-02: Triaged Round 8 (6 upheld). Simplified `moveItems` (dropped `source`, lane-only omit in `save-idea`), decoupled placement from `title` card and made `[wc:context restart]` check idempotent via `can_auto_place`, added `project-lead.md` table note, clarified `setMenuOpen(false)`, and tightened test note; launching Round 9.
- 2026-12-02: Round 9 clean (0 blocking, 0 major; 4 minor upheld and fixed). Added Spec Mermaid diagram, set `status: approved`, ran Ready check, and posted `approval` card.
- 2026-12-02 — T6 accepted (band: scout): updated protocol/app/{lead,cards,cards-lead,project-lead}.md, viewer/app/API.md, and machine/API.md; protocol-rules.test.js passed (56/56).
- 2026-12-02 — T1 accepted (band: scout): implemented `group_explicit`, `getThreadGroup`, `placeThreadIfAuto`, `setThreadBoard`, updated `getBoard`/`moveItems`/`setThreadLane`/`deleteGroup` in `viewer/app/boards.js`; project-board.test.js passed (8/8).
- 2026-12-02 — T5-1 (`wc-11c3c30baf51-worker-5`) stopped after hitting fails-twice guardrail on minimal mock hub fixtures in `app-chat.test.js`; rewrote brief with mock-hub guard and started fresh attempt T5-2 (`wc-11c3c30baf51-worker-6`).
- 2026-12-02 — T3-1 (`wc-11c3c30baf51-worker-4`) stopped after hitting fails-twice guardrail on pre-existing `group_explicit` assertions in `project-lead.test.js` (63/64 passed); rewrote brief naming lines 619, 625, 630–633 and started fresh attempt T3-2 (`wc-11c3c30baf51-worker-7`).
- 2026-12-02 — Choice: T3, `viewer/app/threads.js`: resolve agent stub groups in `createStub` rather than duplicating lookup in `cards.js`.
- 2026-12-02 — Choice: T3, tests: used a `hub.call` interception wrapper in `app-new-thread.test.js` to assert board state before lead startup and tested card rejection directly through the validator.
- 2026-12-02 — T3 accepted (band: scout): implemented thread creation `group`, `save-idea` lane-only omit, and agent `stub` card `group`; 64/64 tests passed across `app-new-thread.test.js`, `app-new-stub.test.js`, and `project-lead.test.js`. Started T4 (`wc-11c3c30baf51-worker-8`).
- 2026-12-02 — T2 accepted (band: scout): implemented `wc.js board groups|place`, `POST /v1/agent/board` relay (`machine/service.js`, `machine/AGENTS.md`), and `POST /wheelchair/api/machine/board` (`viewer/app/routes.js`); 142/142 viewer tests and 23/23 machine tests passed.
- 2026-12-02 — Choice: T5, `viewer/pages/thread.js`: use an optimistic board value while the request runs, restoring the complete prior board state on failure.
- 2026-12-02 — Choice: T5, `viewer/test/app-thread-header-menu.spec.js`: use routed board responses for browser interactions and existing isolated server fixtures for screenshots.
- 2026-12-02 — Choice: T5, `viewer/pages/thread.css`: retain existing 44px phone action buttons alongside the mockup-sized picker.
- 2026-12-02 — T5 accepted (band: scout): implemented thread header Group picker and `/chat` board payload (`viewer/app/chat.js`, `viewer/pages/thread.{js,css}`); 31/31 chat tests and 66/66 Playwright header tests (Chromium & Firefox) passed; desktop and phone screenshots posted.
- 2026-12-02 — T4 accepted (band: scout): implemented New thread screen Group picker (`viewer/pages/new.{html,css,js}`); 62/62 Playwright tests (Chromium & Firefox) passed; desktop and phone screenshots posted. Started T7 (`wc-11c3c30baf51-worker-9`).
- 2026-12-02 — Choice: T7, `docs/guide/`: used unique close matches at 0.8 similarity for replaced source lines in addition to exact unchanged blocks in the difflib remap script.
- 2026-12-02 — Choice: T7, `docs/guide/README.md`: left unchanged because no heading or question changed.
- 2026-12-02 — T7 accepted (band: scout): updated `docs/guide/{projects-and-tools,threads,stubs}.md` and remapped shifted `Source:` citations across 14 guide files (`docs/guide/assistant-and-project-lead.md` untouched); 0 shifted/out-of-range/unmapped references.

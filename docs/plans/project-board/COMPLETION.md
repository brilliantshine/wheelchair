---
slug: project-board
date: 2026-12-02
implemented-by: "standard / gpt-6.1-terra (sub-lead: gemini-4-neon)"
verified-by:
  - round: 1
    lane: "claude / claude-opus-5-5"
    checks: "standard / gpt-6.1-terra"
  - round: 2
    lane: "claude / claude-opus-5-5"
    checks: "standard / gpt-6.1-terra, light / gpt-6-luna"
---

# Completion Report — Project Board & Project-Lead Organization

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Board store (`boards.json` per-project schema, `LANES`, `resolveProject` with single-repo canonicalization & `multi:<id>` existence/machine check, `resolveGroup`, `groupName` reserving `none`/`ungrouped`, `uniqueName`) | this run | `viewer/app/boards.js:1-49` | `node --test viewer/test/project-board.test.js` |
| §1 Read-only `getBoard` (`hub.allThreads()` + `views.readStatus` + `status.resolveThreadStatus`, never `routes.listThreads`, exact 14-field item schema including `id`, `title`, `package_of`, `needs_you`, `saving_files`, defaults `active`/`backlog`) | this run | `viewer/app/boards.js:50-61` | `node --test viewer/test/project-board.test.js` |
| §1 Group CRUD (`createGroup`, `renameGroup`, `deleteGroup` clearing item groups to `null`) and `moveItems` (`hub.threadSnapshot(id)`, lock order: never acquires `hub.withThread` inside `boardsPath` queue, group validation inside queue, `allowedIds` scope enforcement) | this run | `viewer/app/boards.js:63-120` | `node --test viewer/test/project-board.test.js` |
| §1 Best-effort `setThreadLane` (never throws into callers) | this run | `viewer/app/boards.js:122-128` | `node --test viewer/test/project-board.test.js` |
| §2 Lifecycle hooks & D13 (`up_next` for agent-created threads): `createThread` `_initial_lane` before `startSession`, `createStub` `up_next`, `openStub` `archived` 409 guard + `_lane \|\| 'active'` before `startSession`, `restartLead` on unopened stubs (`up_next` for `package_of` or `by === 'assistant'`, else `active`), `assistant-actions.js` `start` `_initial_lane: 'up_next'`, `packages.js` `openStub(..., { _lane: 'up_next' })` | this run | `viewer/app/threads.js:102,147,167,174,219`, `viewer/app/assistant-actions.js:70`, `viewer/app/packages.js:136` | `node --test viewer/test/project-board.test.js viewer/test/app-packages.test.js viewer/test/project-lead.test.js viewer/test/app-new-stub.test.js` |
| §3 HTTP API: `GET /boards`, `POST /boards/groups`, `PUT /boards/groups/:groupId`, `DELETE /boards/groups/:groupId`, `PUT /boards/items/:threadId`; strip `_initial_lane` in `POST /threads`; forward only `{ start_now: body?.start_now }` in `POST /threads/:id/open`; `API.md` documented | this run | `viewer/app/routes.js:86-98,900,1104`, `viewer/app/API.md` | `node --test viewer/test/project-board.test.js` |
| §4 Projects page `Board` tab (`Work \| Board \| Settings`), `?tab=board`, mount/unmount/refresh lifecycle, multi-repo identity support | this run | `viewer/pages/projects.html:16-17,45,80`, `viewer/pages/projects.js:61,115,396-398,968` | `npm --prefix viewer run test:browser -- app-project-board.spec.js app-views.spec.js app-project-lead.spec.js` |
| §4 Board UI: `By priority` (4 lanes, plain counts, no amber limit) & `By topic` views, group/lane filter chips, `+ New group` & `Manage groups` CRUD with background-poll draft preservation and immediate `Cancel`/toggle, `Move`/`Group` selects, `Open →` vs `Start →` (with `package_of` / `saving_files` using `Open →`), phone collapsible lanes & scrollable filter strip, stale request sequence guard | this run | `viewer/pages/project-board.js:1-98`, `viewer/pages/views.css:395-447`, `viewer/test/firefox-specs.js:11` | `npm --prefix viewer run test:browser -- app-project-board.spec.js app-views.spec.js app-project-lead.spec.js` |
| §5 Project-lead actions (`board`, `board-group`, `board-move`, `save-idea` defaulting to `backlog`, `cleanGroups`/`cleanItems` `[redacted]` & `package_of: null` outside scope, saved-stub placement error `{ok:false, error, thread, url}`), `wc.js` CLI parsing & retry policy (only `board` retries on `hub unavailable`), protocol docs (`project-lead.md`, `assistant.md`) | this run | `viewer/app/project-lead-actions.js:74-108`, `viewer/app/wc.js:119,139-160,273`, `protocol/app/project-lead.md:44,76-83`, `protocol/app/assistant.md:91` | `node --test viewer/test/project-lead.test.js viewer/test/wc-cli.test.js viewer/test/protocol-rules.test.js machine/test/name-guard.test.js` |
| §6 Router (`viewer/AGENTS.md`) & user guide (`docs/guide/projects-and-tools.md`, `docs/guide/assistant-and-project-lead.md`, `docs/guide/README.md`) plus script-remapped `Source:` citations across all `docs/guide/*.md` | this run | `viewer/AGENTS.md`, `docs/guide/projects-and-tools.md`, `docs/guide/assistant-and-project-lead.md`, `docs/guide/README.md`, `docs/guide/handoffs.md`, `docs/guide/pull-requests.md`, `docs/guide/settings.md`, `docs/guide/stubs.md`, `docs/guide/sudo.md`, `docs/guide/threads.md` | `node --test viewer/test/protocol-rules.test.js` + Python `Source:` citation audit (805 citations, 0 invalid) |

## Deviations from plan

- None from Spec §1–§6.
- Minor UI note documented in T3 report (`docs/plans/project-board/reports/T3.md`): the `Move` and `Group` `<select>` controls display their action label (`Move ▾` / `Group ▾`) until opened with a `✓` on the currently assigned option, styled with `appearance: none` and compact widths matching the agreed desktop (1280×800) and phone (390×844) mockups.

## Routers

- Updated `viewer/AGENTS.md`:
  - Added `app/boards.js` — Per-project kanban board store, groups, lane and group placement, and lifecycle hooks.
  - Added `pages/project-board.js` — Projects page Board tab: priority and topic views, group filters and management, lane and group controls, and stub opening.
- No ownership moved outside `viewer/` (no other routers needed updates).

## Validation evidence

### 1. Backend & lifecycle tests (T1)
```text
$ node --test viewer/test/project-board.test.js viewer/test/app-packages.test.js viewer/test/project-lead.test.js viewer/test/app-new-stub.test.js
ℹ tests 88
ℹ pass 88
ℹ fail 0
```

### 2. Project-lead actions, CLI, protocols & name-guard tests (T2)
```text
$ node --test viewer/test/project-lead.test.js viewer/test/wc-cli.test.js viewer/test/protocol-rules.test.js machine/test/name-guard.test.js
ℹ tests 102
ℹ pass 102
ℹ fail 0
```

### 3. Browser tests in Chromium and Firefox (T3)
```text
$ npm --prefix viewer run test:browser -- app-project-board.spec.js app-views.spec.js app-project-lead.spec.js
  28 skipped
  132 passed (2.5m)
```
Screenshots inspected against agreed mockups and posted as `image` cards:
- `/tmp/wc-t3-2/board-desktop.png` vs `docs/plans/project-board/artifacts/board-desktop.html` (1280×800)
- `/tmp/wc-t3-2/board-phone.png` vs `docs/plans/project-board/artifacts/board-phone.html` (390×844)

### 4. Router & user guide citation audit (T4)
```text
$ node --test viewer/test/protocol-rules.test.js
ℹ tests 56
ℹ pass 56
ℹ fail 0

$ python3 <guide citation check against merge-base 02988e838d5ac8bb10b103b41a3d89c188ef1254>
base=02988e838d5ac8bb10b103b41a3d89c188ef1254 total=805 bad=0
```

### 5. Pre-push full test run (`bash test-support/full-run.sh` on verified commit `f958a746a708776606e9ccd3a57fc4a13efdbdda`)

`summary.txt`:
```text
commit f958a746a708776606e9ccd3a57fc4a13efdbdda
suite viewer-browser exit 1 seconds 699
suite viewer-node exit 0 seconds 143
suite machine exit 0 seconds 183
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 17
suite install exit 0 seconds 46
suite sudo-helper exit 0 seconds 10
```

All 7 non-browser suites exited `0`. In `viewer-browser`, 2,376 tests passed (46 skipped) and 3 Chromium tests failed; all 3 were re-run in a clean detached scratch clone at comparison commit `02988e838d5ac8bb10b103b41a3d89c188ef1254` and confirmed already failing on `main` with the exact same errors:

1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — `Test timeout of 30000ms exceeded. Error: page.unrouteAll: Target page, context or browser has been closed` (confirmed identical at `02988e838`).
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — `Test timeout of 30000ms exceeded` on line 94 (`<span class="group-name">project</span> from <nav class="col-list" aria-label="Threads">…</nav> subtree intercepts pointer events`, confirmed identical at `02988e838`).
3. `[chromium] › test/app-threads.spec.js:943:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `Expected pattern: /You picked Not quite/, Received string: " Answered"` at line 952 (confirmed identical at `02988e838`).

## Known gaps / residual risks

- Accepted Risk (Round 1): Hub crash in the sub-second window between saving a thread/stub transition (`openStub`, `restartLead`, `createStub`, `start`, or `save-idea`) and writing `boards.json` can leave a thread in its prior/default lane until moved.
- Minor UI behaviors noted by `bigger-scout` on T3-2 (non-blocking):
  - Transient poll errors in `project-board.js` stay visible until the next mutation or remount.
  - `.board-foot select` uses compact fixed widths (`42px`/`47px` desktop, `59px`/`65px` phone) with `appearance: none`, which render unclipped in Chromium and Firefox screenshots at 1280×800 and 390×844.

## Remediation rounds

### Remediation 1 — 2026-12-02

- **Verifier attempt 1** (`claude / claude-opus-5-5`, commit `567b17287b00a31a46784ec642d834a31e5f8ee3`) reported 1 gap:
  - `§5 board-move return shape`: `viewer/app/project-lead-actions.js:91-92` double-wrapped `boards.moveItems(...)` as `{ ok: true, updated: { updated: [...] } }`.
- **Fix (`R1-1`, `light / gpt-6-luna`, commit `b89e3539c`):** Destructured `{ updated }` from `boards.moveItems(...)` in `viewer/app/project-lead-actions.js:91-92` and added explicit response assertions (`ok`, `Array.isArray(updated)`, exact `{ thread_id, lane, group }` entries) in `viewer/test/project-lead.test.js:622-633`.
- **Validation:**
```text
$ node --test viewer/test/project-lead.test.js viewer/test/project-board.test.js
ℹ tests 41
ℹ pass 41
ℹ fail 0
```

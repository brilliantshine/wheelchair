---
slug: auto-group-threads
date: 2026-12-02
implemented-by: standard / gpt-6.1-terra (T1–T7; T3 and T5 brief retries on standard / gpt-6.1-terra)
verified-by: []
---

# Completion Report — Auto-place threads into project groups

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1 `boards.json` item `group_explicit` & `getBoard` | this run | `viewer/app/boards.js:50-58` | `node --test viewer/test/project-board.test.js` (8/8 pass) |
| §1 `getThreadGroup` (no thread scan, deleted-project 404 fallback) | this run | `viewer/app/boards.js:122-128` | `node --test viewer/test/project-board.test.js`, `viewer/test/app-chat.test.js` |
| §1 `moveItems` (lane-only preserves group & `group_explicit`; group move sets `group_explicit: true`) | this run | `viewer/app/boards.js:97-119` | `node --test viewer/test/project-board.test.js`, `viewer/test/project-lead.test.js` |
| §1 `placeThreadIfAuto` (validates thread/groupRef, checks `no-groups`/`already-set`, places with `group_explicit: false`) | this run | `viewer/app/boards.js:129-141` | `node --test viewer/test/project-board.test.js`, `viewer/test/app-hub.test.js` |
| §1 `setThreadBoard` (`ifAuto` guard, concurrent-delete fallback) & `setThreadLane` (preserves group & `group_explicit`) | this run | `viewer/app/boards.js:142-160` | `node --test viewer/test/project-board.test.js`, `viewer/test/app-new-thread.test.js`, `viewer/test/app-new-stub.test.js` |
| §1 `deleteGroup` (clears `group` and deletes `group_explicit`) | this run | `viewer/app/boards.js:88-96` | `node --test viewer/test/project-board.test.js` |
| §2 `wc.js board groups` (`postSessionWithRetry`) and `wc.js board place <group>` (single `request`) | this run | `viewer/app/wc.js:262-276` | `node --test viewer/test/wc-cli.test.js` |
| §2 Machine `POST /v1/agent/board` relay (rejects `project_lead`/`assistant`, overwrites `calling_session`, single-shot relay to hub) | this run | `machine/service.js:3050-3063` | `bash machine/test/run.sh machine/test/board-relay.test.js machine/test/project-lead.test.js` (23/23 pass) |
| §2 Hub `POST /wheelchair/api/machine/board` (validates action, 404→403 lead check, `groups` with `can_auto_place`, `place`) | this run | `viewer/app/routes.js:851-862` | `node --test viewer/test/app-hub.test.js` |
| §3 `threads.createThread` optional `group` (`auto`/omitted, explicit `none`, named group validated before save and persisted before lead start; Save for later auto leaves ungrouped) | this run | `viewer/app/threads.js:65-115` | `node --test viewer/test/app-new-thread.test.js`, `viewer/test/app-new-stub.test.js` |
| §3 `project-lead-actions.js` `board-move` (`source` removed; `group_explicit: true` on group moves) and `save-idea` (omits `group` when `input.group === undefined`) | this run | `viewer/app/project-lead-actions.js:90-107` | `node --test viewer/test/project-lead.test.js` |
| §4 `card.js` `stub` optional `group` field (trimmed 1–60, rejects `none`/`ungrouped`, refuses `group` with `adds_to`) | this run | `viewer/app/card.js:196-206`, `viewer/app/card.js:252` | `node --test viewer/test/app-new-stub.test.js` |
| §4 `threads.createStub` validates `card.group` (422 `no such group`) and sets `{ lane: 'up_next', group, group_explicit: false, ifAuto: true }` | this run | `viewer/app/threads.js:133-163` | `node --test viewer/test/app-new-stub.test.js` |
| §5 New thread screen Group picker (hidden when 0 groups/failed, resets on project/machine change & `fillProjects()`, monotonic `boardSeq`, sends `group` only when loaded) | this run | `viewer/pages/new.html:34-35`, `viewer/pages/new.css:1-4`, `viewer/pages/new.js:313-388`, `viewer/pages/new.js:589-592` | `npm --prefix viewer run test:browser -- app-new-thread.spec.js` (62/62 pass, Chromium & Firefox) + desktop/phone screenshots |
| §5 `/threads/:id/chat` `board` payload on nested `thread` (omitted for special threads, deleted-project fallback) | this run | `viewer/app/chat.js:154-156` | `node --test viewer/test/app-chat.test.js` (31/31 pass) |
| §5 Thread page header Group picker (`Auto (ungrouped)` when auto-eligible, saves via `PUT /boards/items/:id`, `headSignature`, focus/blur/menu/verify/export/`fetchChat` guards) | this run | `viewer/pages/thread.css:14-16`, `viewer/pages/thread.css:265`, `viewer/pages/thread.js:103-110`, `viewer/pages/thread.js:329-417`, `viewer/pages/thread.js:479-495`, `viewer/pages/thread.js:2245-2268`, `viewer/pages/thread.js:2335-2360` | `npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js` (66/66 pass, Chromium & Firefox) + desktop/phone screenshots |
| §6 Protocol docs (`lead.md`, `cards.md`, `cards-lead.md`, `project-lead.md`) & API docs (`viewer/app/API.md`, `machine/API.md`) | this run | `protocol/app/lead.md:201`, `protocol/app/lead.md:1065`, `protocol/app/cards.md:270`, `protocol/app/cards-lead.md:275-282`, `protocol/app/project-lead.md:81-83`, `viewer/app/API.md:10-18`, `viewer/app/API.md:54`, `machine/API.md:49` | `node --test viewer/test/protocol-rules.test.js` (56/56 pass) + rendered markdown & stage handoff review |
| §6 User guide updates (`projects-and-tools.md`, `threads.md`, `stubs.md`) & script-driven `Source:` remap across 14 guide files | this run | `docs/guide/projects-and-tools.md:23`, `docs/guide/threads.md:7`, `docs/guide/threads.md:31`, `docs/guide/stubs.md:7`, `docs/guide/stubs.md:19` (+ 11 remapped guide files) | difflib `Source:` verification script (0 issues across 14 files) + `git diff --check` |

## Deviations from plan

- `viewer/app/cards.js` and `viewer/pages/thread.html` needed no changes: `threads.createStub` already owns stub creation/validation and `thread.js` renders the header dynamically.
- `docs/guide/README.md` was checked and left unchanged because no headings or questions changed.

## Routers

- `machine/AGENTS.md:9`: updated the `service.js` role description to include `board` in the `/v1/agent/{assistant,project-lead,package,board}` relays.
- No other router (`AGENTS.md`) needed updates; ownership did not move between directories.

## Validation evidence

All targeted validation commands from the Spec were executed by the sub-lead against each task's worktree before merge:

- **T1 (`viewer/test/project-board.test.js`)**: `8/8 pass`, `0 fail`
- **T2 (`viewer/test/wc-cli.test.js`, `viewer/test/app-hub.test.js`, `machine/test/board-relay.test.js`, `machine/test/project-lead.test.js`, `app-project-board.spec.js`)**:
  - `node --test viewer/test/wc-cli.test.js viewer/test/app-hub.test.js`: `142/142 pass`, `0 fail`
  - `bash machine/test/run.sh machine/test/board-relay.test.js machine/test/project-lead.test.js`: `23/23 pass`, `0 fail`
  - `npm --prefix viewer run test:browser -- app-project-board.spec.js`: `14/14 pass` (Chromium & Firefox)
- **T3 (`viewer/test/app-new-thread.test.js`, `viewer/test/app-new-stub.test.js`, `viewer/test/project-lead.test.js`)**: `64/64 pass`, `0 fail`
- **T4 (`npm --prefix viewer run test:browser -- app-new-thread.spec.js`)**: `62/62 pass` (Chromium & Firefox, 26.1s); desktop (`1280×800`) and phone (`390×844`) screenshots posted against `mockup-new-desktop` and `mockup-new-phone`
- **T5 (`viewer/test/app-chat.test.js`, `npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js`)**:
  - `node --test viewer/test/app-chat.test.js`: `31/31 pass`, `0 fail`
  - `npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js`: `66/66 pass` (Chromium & Firefox, 1.2m); desktop (`1280×800`) and phone (`390×844`) screenshots posted against `mockup-thread-desktop` and `mockup-thread-phone`
- **T6 (`viewer/test/protocol-rules.test.js`)**: `56/56 pass`, `0 fail`; rendered markdown and stage handoffs checked
- **T7 (difflib `Source:` verification against merge-base `3f02540e9a95cda39f3850cc8237e780f60aca5f` + `git diff --check`)**: `TOTAL: 0 issues across 14 guide files`, `git diff --check` exit 0; `docs/guide/assistant-and-project-lead.md` untouched

## Known gaps / residual risks

- None. Hard scope exclusions (`viewer/app/project-lead.js`, `viewer/app/assistant-actions.js`, `protocol/app/assistant.md`, `docs/guide/assistant-and-project-lead.md`, `viewer/pages/project-board.*`, `viewer/pages/threads.js`) remain untouched.
- Background Project lead auto-grouping on "Save for later" is intentionally deferred to follow-up stub `18cdcc25-e656-4e94-b92b-0f90dd76042a` (Decision #12).

## Remediation rounds

(None yet.)

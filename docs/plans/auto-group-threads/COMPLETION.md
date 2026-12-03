---
slug: auto-group-threads
date: 2026-12-02
implemented-by: standard / gpt-6.1-terra (T1–T7; T3 and T5 brief retries on standard / gpt-6.1-terra)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra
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

### Verification attempt 1 (`claude / claude-opus-5-5`)

`VERDICT: PASS` on commit `011b24310a8cb9b547644a4258874728381f1914` (0 gaps, 0 rare paths):
- `node --test viewer/test/project-board.test.js ... viewer/test/protocol-rules.test.js`: exit 0, 301 pass, 0 fail.
- `bash machine/test/run.sh machine/test/board-relay.test.js machine/test/project-lead.test.js`: exit 0, 23 pass, 0 fail.
- `npm --prefix viewer run test:browser -- app-new-thread.spec.js app-thread-header-menu.spec.js app-project-board.spec.js`: exit 0, 142 passed (Chromium & Firefox).

### Pre-push full run (`test-support/full-run.sh` on `011b24310a8cb9b547644a4258874728381f1914`)

```text
commit 011b24310a8cb9b547644a4258874728381f1914
suite viewer-browser exit 1 seconds 718
suite viewer-node exit 0 seconds 148
suite machine exit 0 seconds 187
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 54
suite sudo-helper exit 0 seconds 10
```

**Failures confirmed already on main (`3f02540e9a95cda39f3850cc8237e780f60aca5f`):**
All 7 deterministic failures in `viewer-browser` (out of 2405 passed, 46 skipped) reproduce identically (same test, same error) at comparison commit `3f02540e9a95cda39f3850cc8237e780f60aca5f`:
1. `[chromium]` & `[firefox]` `test/background-rendering.spec.js:285:3` (1280px & 390px, 4 tests): `expect(locator('.v-group')).toHaveCount(8)` — `Expected: 8, Received: 9` (pre-existing on main after `0a8396feb` added the 9th stage).
2. `[chromium]` `test/app-asides.spec.js:51:1`: `Test timeout of 30000ms exceeded` / `page.unrouteAll: Target page, context or browser has been closed` — reproduced identically on `3f02540e9a95cda39f3850cc8237e780f60aca5f`.
3. `[chromium]` `test/app-hidden-tabs.spec.js:79:1`: `Test timeout of 30000ms exceeded` (`<span class="group-name">project</span>` intercepts pointer events on `Aside 1 ·`) — reproduced identically on `3f02540e9a95cda39f3850cc8237e780f60aca5f`.
4. `[chromium]` `test/app-threads.spec.js:959:5`: `phone › S4: a double tap sends one press` (`Expected pattern: /You picked Not quite/, Received string: " Answered"`) — reproduced identically on `3f02540e9a95cda39f3850cc8237e780f60aca5f`.

The 8th failure from the full run (`[chromium]` `test/background-network.spec.js:218:1`, `failed late save cannot affect a new section visit`) was a load-induced transient and passed on immediate re-run (`npm --prefix viewer run test:browser -- background-network.spec.js`).

### Post-merge verification (`standard / gpt-6.2-sol` on `d076bb96b9bd646e815b2055ed2e4af1ba5a6195`)

After merging `origin/main` (`8346f6b8f455a3cdf869e2e7cfdb7003343a82cf`) to resolve PR conflicts (`f7331ddbe`) and fixing three merge/sizing gaps in `d076bb96b9bd646e815b2055ed2e4af1ba5a6195`:
- `VERDICT: PASS` on `d076bb96b9bd646e815b2055ed2e4af1ba5a6195` (0 gaps):
  - `npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js`: exit 0, 66 passed.
  - Plan browser specs: exit 0, 142 passed (Chromium & Firefox).
  - Plan viewer Node tests: exit 0, 301 passed.
  - Plan machine tests: exit 0, 23 passed.
  - `node --test machine/test/name-guard.test.js`: exit 0, 2 passed.

### Post-merge full run (`test-support/full-run.sh` on `d076bb96b9bd646e815b2055ed2e4af1ba5a6195`)

```text
commit d076bb96b9bd646e815b2055ed2e4af1ba5a6195
suite viewer-browser exit 1 seconds 722
suite viewer-node exit 0 seconds 163
suite machine exit 0 seconds 189
suite test-support exit 0 seconds 38
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 47
suite sudo-helper exit 0 seconds 9
```

All 7 failures in `viewer-browser` (2,413 passed, 46 skipped) are the exact same 7 pre-existing deterministic failures confirmed on `main` above (`background-rendering.spec.js:285` ×4, `app-asides.spec.js:51`, `app-hidden-tabs.spec.js:79`, `app-threads.spec.js:959`).

### Post-merge verification 2 (`standard / gpt-6.2-sol` on `a0078259c4814bb106899bdc30ed1affdbc1ee02`)

After PR #296 (`7d954d96326e340d87ba86e79583be0131697891`) landed on `main`, merged `origin/main` at `a0078259c4814bb106899bdc30ed1affdbc1ee02` (`viewer/pages/thread.js` auto-merged; `docs/guide/agents-and-models.md:33` remapped):
- `VERDICT: PASS` on `a0078259c4814bb106899bdc30ed1affdbc1ee02` (0 gaps):
  - Plan viewer Node tests: exit 0, 301 passed.
  - Plan machine tests: exit 0, 23 passed.
  - `app-thread-header-menu`, `app-new-thread`, `app-project-board`: exit 0, 142 passed.
  - `app-views.spec.js`: exit 0, 110 passed, 28 skipped.
  - PR #296 cases in `app-ui` and `app-threads`: exit 0, 6 passed.

### Post-merge full run 2 (`test-support/full-run.sh` on `a0078259c4814bb106899bdc30ed1affdbc1ee02`)

```text
commit a0078259c4814bb106899bdc30ed1affdbc1ee02
suite viewer-browser exit 1 seconds 724
suite viewer-node exit 0 seconds 156
suite machine exit 0 seconds 190
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 20
suite install exit 0 seconds 47
suite sudo-helper exit 0 seconds 10
```

All 7 failures in `viewer-browser` (2,417 passed, 46 skipped) are the exact same 7 pre-existing deterministic failures confirmed on `main` above.

### Post-merge verification 3 (`standard / gpt-6.2-sol` on `ecb97018f950307048d8b02fa37b810ab3735271`)

After PR #294 (`bad3e2f00de8e5b7c5e3e3d1babefcb2f81c825f`, `project-board-usability`) landed on `main`, merged `origin/main` at `ecb97018f950307048d8b02fa37b810ab3735271` (zero code conflicts; combined `docs/guide/projects-and-tools.md` board section):
- `VERDICT: PASS` on `ecb97018f950307048d8b02fa37b810ab3735271` (0 gaps):
  - Plan viewer Node tests: exit 0, 301 passed.
  - Plan machine tests: exit 0, 23 passed.
  - `app-new-thread`, `app-thread-header-menu`, `app-project-board`: exit 0, 161 passed (Chromium & Firefox).

### Post-merge full run 3 (`test-support/full-run.sh` on `ecb97018f950307048d8b02fa37b810ab3735271`)

```text
commit ecb97018f950307048d8b02fa37b810ab3735271
suite viewer-browser exit 1 seconds 724
suite viewer-node exit 0 seconds 150
suite machine exit 0 seconds 187
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 20
suite install exit 0 seconds 47
suite sudo-helper exit 0 seconds 8
```

All 7 failures in `viewer-browser` (2,436 passed, 47 skipped) are the exact same 7 pre-existing deterministic failures confirmed on `main` above.

## Known gaps / residual risks

- None. Hard scope exclusions (`viewer/app/project-lead.js`, `viewer/app/assistant-actions.js`, `protocol/app/assistant.md`, `docs/guide/assistant-and-project-lead.md`, `viewer/pages/project-board.*`, `viewer/pages/threads.js`) remain untouched.
- Background Project lead auto-grouping on "Save for later" is intentionally deferred to follow-up stub `18cdcc25-e656-4e94-b92b-0f90dd76042a` (Decision #12).

## Remediation rounds

- **PR conflict merge & repair (`f7331ddbe` → `d076bb96b`):** Merged `origin/main` (`8346f6b8f`). `verifier-2` caught a dropped saved-stub editing section in `docs/guide/stubs.md`, a shifted line citation in `docs/guide/projects-and-tools.md:27` (`367` → `376`), and `.btn.small` making `#thread-group` 30px instead of 38px in `viewer/pages/thread.js:490`. Fixed in `d076bb96b` and passed by `verifier-3`.

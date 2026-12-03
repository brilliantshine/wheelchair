---
slug: board-lane-visibility
date: 2026-12-03
implemented-by: standard (gpt / gpt-6.1-terra)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra)
---

# Completion Report — Show or hide priority groups in the Threads list

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1.1 `DEFAULT_VISIBLE_LANES = ['active', 'up_next']` | this run | `viewer/app/boards.js:16,192` | `viewer/test/project-board.test.js:197` |
| §1.2 `visibleLanesOf(board)` normalization (array/empty/missing) | this run | `viewer/app/boards.js:17,192` | `viewer/test/project-board.test.js:197,210` |
| §1.3 `getBoard` returns `visible_lanes` | this run | `viewer/app/boards.js:52,63` | `viewer/test/project-board.test.js:197,210,233` |
| §1.4 `setLaneVisibility` validation, persistence, return shape | this run | `viewer/app/boards.js:74-83,192` | `viewer/test/project-board.test.js:210,219,226,233` |
| §1.5 `threadListVisibility` (single/multi-repo, deleted multi-repo fallback, skip special, default lane) | this run | `viewer/app/boards.js:85-100,192` | `viewer/test/app-thread-list.test.js:112,125,138` |
| §2.1 `PUT /boards/lanes/:lane` route | this run | `viewer/app/routes.js:89` | `viewer/test/project-board.test.js:210,219,226,233` |
| §2.2 `listThreads` enriches `board_lane` and `show_in_threads` (both lean and full) | this run | `viewer/app/routes.js:928-941` | `viewer/test/app-thread-list.test.js:112,125,138` |
| §2.3 `viewer/app/API.md` updates (`GET /boards`, `PUT /boards/lanes/:lane`, `GET /threads`) | this run | `viewer/app/API.md:10-12,175-178` | T1 scout review |
| §3.1 Inline "Show in list" checkbox per priority lane (Priority view only, hidden in Topic/Quick manage, `aria-label`, default checked) | this run | `viewer/pages/project-board.js:195-202` | `viewer/test/app-project-board.spec.js:349,356` |
| §3.2 Concurrent toggle state (`pendingVisibility`, `seq++` on start & success, per-lane merge, `redraw(true)`, focus preservation & `refocusVisLane`, `pointerdown` exclusion, safe `setSelectionRange`) | this run | `viewer/pages/project-board.js:6-7,48-73,191,218-236` | `viewer/test/app-project-board.spec.js:361,366,374,382,393` |
| §3.3 Responsive CSS for `.board-lane-head` / `.board-lane-vis` matching v2 desktop & phone mockups, narrow-width wrap, `.saving` opacity | this run | `viewer/pages/views.css:420-424,446-448` | `viewer/test/app-project-board.spec.js:382,387` + desktop/phone screenshots |
| §4.1 `isVisibleByBoard(t)` predicate (search/archived bypass, `show_in_threads !== false`, Needs you, `currentId`, package member Needs you/`currentId`) | this run | `viewer/pages/threads.js:221-225` | `viewer/test/app-threads.spec.js:1333,1344,1353,1381,1391` |
| §4.2 Project sections & Needs-you Project Lead rows (omit empty filtered projects + ordinary leads; retain Needs-you lead honoring collapse state & amber dot) | this run | `viewer/pages/threads.js:269-280,295-315` | `viewer/test/app-threads.spec.js:1333,1366` |
| §4.3 Empty state message (`emptyEl.hidden` after lead-only groups; `"No threads in shown priority groups."` vs `"No threads yet."`) | this run | `viewer/pages/threads.js:221,280-284` | `viewer/test/app-threads.spec.js:1366,1397` |
| §5.1–5.4 User guide updates (`projects-and-tools.md`, `threads.md`, `stubs.md`, `assistant-and-project-lead.md`, `README.md`) & script-driven `Source:` line remap | this run | `docs/guide/projects-and-tools.md`, `docs/guide/threads.md`, `docs/guide/stubs.md`, `docs/guide/assistant-and-project-lead.md`, `docs/guide/README.md` | T4 `verify_sources.py` (406 citations checked, 0 errors) + `git diff --check` |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router (`AGENTS.md`) needed updating.

## Validation evidence

### 1. Hub unit & API tests (T1)
Command: `node --test viewer/test/project-board.test.js viewer/test/app-thread-list.test.js machine/test/name-guard.test.js`
Result: exit 0 — 23/23 passed (`# tests 23`, `# pass 23`, `# fail 0`).

### 2. Projects board & graph browser tests (T2)
Command: `npm --prefix viewer run test:browser -- app-project-board.spec.js browser.spec.js`
Result: exit 0 — 171 passed, 1 existing skip (`1 skipped, 171 passed (1.8m)`), covering both Chromium and Firefox.

### 3. Threads list browser tests (T3)
Command: `npm --prefix viewer run test:browser -- app-threads.spec.js`
Result: 221/222 passed (all 7 new board-lane visibility tests and both updated stub-dependent tests passed in both Chromium and Firefox).
1 pre-existing failure: `[chromium] › test/app-threads.spec.js:969:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` (`Expected pattern: /You picked Not quite/, Received string: " Answered"`). Confirmed pre-existing before T3 touched `viewer/pages/threads.js` or `viewer/test/app-threads.spec.js` (reproduced identically with the same test and error on commit `e0cacc127` prior to merging T3).

### 4. User guide & `Source:` citation verification (T4)
Command: `python3 /tmp/verify_sources.py` + `git diff --check`
Result: exit 0 — 406 `Source:` citations checked across 5 guide files, 0 errors; `git diff --check` clean (no output).

## Known gaps / residual risks

- Pre-existing Chromium phone failure in `viewer/test/app-threads.spec.js` (`phone › S4: a double tap sends one press...`, unrelated to board lane visibility; reproduced prior to T3).

## Remediation rounds

None — Attempt 1 Quick verification (`claude / claude-opus-5-5`, cross-family against `gpt / gpt-6.1-terra`) passed (`VERDICT: PASS`) on commit `c3b21f548a4dcf5db803718e7545e0b3ca5d22bf`:
- `node --test viewer/test/project-board.test.js viewer/test/app-thread-list.test.js machine/test/name-guard.test.js`: 23/23 passed (exit 0).
- `npm --prefix viewer run test:browser -- app-project-board.spec.js app-threads.spec.js browser.spec.js`: 392 passed, 1 skipped, 1 pre-existing failure (`[chromium] › app-threads.spec.js:969 › phone › S4: a double tap sends one press…` — confirmed failing identically on comparison commit `b411103d0dbcc031679d501b4265f027631d3eed` at `app-threads.spec.js:959`).
- All 4 mockup comparisons (desktop 1280×760 and phone 390×844) matched; repo law (`CONTRIBUTING.md` at merge-base) checked clean; 0 rare paths accepted.

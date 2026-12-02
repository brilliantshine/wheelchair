---
slug: threads-sidebar
date: 2026-12-02
implemented-by: standard (gpt / gpt-6.1-terra: T1, T2, T3)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra)
    verdict: PASS
    commit: 59e300a7564a939d56f0b84f7c582edaf3314013
---

# Completion Report — Better threads sidebar

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Sidebar toolbar markup (`#list-controls`, `.list-search`, `.list-sort-row`, leaving `.list-head`, `#new-toggle`, `#list-collapse`, `thread.css` untouched) | this run | `viewer/pages/threads.html:18-27`, `viewer/pages/thread.html:27-36` | `viewer/test/app-threads.spec.js:1147-1174, 1243-1254`; `test/app-ui.spec.js` |
| §2 Persistence (`wheelchair.collapsedProjects`, `wheelchair.threadSort`, `wheelchair.threadSearch`), cross-tab `storage` sync, refresh & `.group-toggle` focus stability | this run | `viewer/pages/threads.js:10-40, 210-211, 343-346` | `viewer/test/app-threads.spec.js:1107-1145, 1213-1219, 1221-1241` |
| §3 Sorting (`user`, `created`, `project` modes with tie-breakers, `sameName` labels computed before group sort, active and Archived views) | this run | `viewer/pages/threads.js:79-80, 217-218, 264-289` | `viewer/test/app-threads.spec.js:1221-1241` |
| §4 Collapsible project groups (plain `Archived` banner, `<li class="group-label group-header[ path]" data-project-key>`, SVG chevron, collapsed count + amber attention dot, read-modify-write with in-memory fallback, disabled during search, hides lead and member rows when collapsed) | this run | `viewer/pages/threads.js:25, 38, 224, 312-335` | `viewer/test/app-threads.spec.js:1107-1145, 1147-1174`; `test/app-project-lead.spec.js` |
| §5 Search bar & filtering (`input`, `Escape`, `#list-search-clear`, case-insensitive AND tokenization, `stageSearchText`, shared `packageItemStatus`, Decision 11 haystacks, forced-open disabled `packageRow()`, `No matching threads.`, hiding onboarding/revoke notices during search) | this run | `viewer/pages/threads.js:29-34, 134-173, 212-216, 222, 226, 243, 294-309, 342` | `viewer/test/app-threads.spec.js:1147-1211`; `test/app-packages.spec.js`, `test/app-assistant.spec.js` |
| §6 Styling (theme CSS variables matching mockups, WebKit cancel button suppression, `.group-toggle:disabled` & `.package-toggle:disabled`, mobile `< 900px` sizing, `240px`/`390px` no overflow, `.list-archived` untouched) | this run | `viewer/pages/app.css:339-365` | `viewer/test/app-threads.spec.js:1243-1254`; `test/app-ui.spec.js`; T1 mockup comparison screenshots posted as image cards |
| §7 User Guide (new Q&A in `docs/guide/threads.md`, index link in `docs/guide/README.md`, script-driven `Source:` line remap in `docs/guide/threads.md` and `docs/guide/handoffs.md`) | this run | `docs/guide/threads.md:33-52, 71`, `docs/guide/handoffs.md:27`, `docs/guide/README.md:11` | Python `Source:` citation & anchor verification script (exit 0, pasted in `docs/plans/threads-sidebar/reports/T3.md`) |
| §8 Playwright browser tests (collapse & persistence, two-tab `storage` sync, search & aliases & standalone badge, package member & archived package search, poll stability, sorting & persistence, desktop collapse & mobile fit) | this run | `viewer/test/app-threads.spec.js:1099-1255` | `npm --prefix viewer run test:browser -- test/app-threads.spec.js -g "threads sidebar controls"` (14/14 passed in Chromium & Firefox) |

## Deviations from plan

None. Minor non-functional implementation choices (e.g., wrapping long project names with `overflow-wrap: anywhere`, stroked 24×24 SVG chevron/search icons, keeping the `'Archived'` banner visible on empty archived search) are logged in `docs/plans/threads-sidebar/PLAN.md` under `## Log`.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

### 1. Name guard (`node --test machine/test/name-guard.test.js`)

```text
✔ detector recognizes name checks across lines (5.598293ms)
✔ tool names do not dispatch outside connectors (240.04575ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
```

### 2. New sidebar Playwright tests (`npm --prefix viewer run test:browser -- test/app-threads.spec.js -g "threads sidebar controls"`)

```text
Running 14 tests using 2 workers
  ✓   1 [firefox]  › test/app-threads.spec.js:1107:3 › threads sidebar controls › 1: project collapse preserves focus, attention and state (1.9s)
  ✓   2 [chromium] › test/app-threads.spec.js:1107:3 › threads sidebar controls › 1: project collapse preserves focus, attention and state (1.1s)
  ✓   3 [chromium] › test/app-threads.spec.js:1133:3 › threads sidebar controls › 2: project collapse and sort synchronize across tabs (639ms)
  ✓   4 [chromium] › test/app-threads.spec.js:1147:3 › threads sidebar controls › 3: search filters visible text and temporarily expands projects (851ms)
  ✓   5 [firefox]  › test/app-threads.spec.js:1133:3 › threads sidebar controls › 2: project collapse and sort synchronize across tabs (1.0s)
  ✓   6 [chromium] › test/app-threads.spec.js:1176:3 › threads sidebar controls › 4: package searches use displayed member status and archived coordinator state (1.1s)
  ✓   7 [firefox]  › test/app-threads.spec.js:1147:3 › threads sidebar controls › 3: search filters visible text and temporarily expands projects (1.2s)
  ✓   8 [chromium] › test/app-threads.spec.js:1213:3 › threads sidebar controls › 5: polling preserves search value and focus (5.3s)
  ✓   9 [firefox]  › test/app-threads.spec.js:1176:3 › threads sidebar controls › 4: package searches use displayed member status and archived coordinator state (1.3s)
  ✓  10 [firefox]  › test/app-threads.spec.js:1213:3 › threads sidebar controls › 5: polling preserves search value and focus (5.6s)
  ✓  11 [chromium] › test/app-threads.spec.js:1221:3 › threads sidebar controls › 6: sort orders groups and members and persists (682ms)
  ✓  12 [chromium] › test/app-threads.spec.js:1243:3 › threads sidebar controls › 7: controls follow desktop sidebar collapse and fit mobile (446ms)
  ✓  13 [firefox]  › test/app-threads.spec.js:1221:3 › threads sidebar controls › 6: sort orders groups and members and persists (883ms)
  ✓  14 [firefox]  › test/app-threads.spec.js:1243:3 › threads sidebar controls › 7: controls follow desktop sidebar collapse and fit mobile (737ms)
  14 passed (14.1s)
```

### 3. Related browser suites (`test/app-packages.spec.js`, `test/app-project-lead.spec.js`, `test/app-multi-repo.spec.js`, `test/app-ui.spec.js`, `test/app-assistant.spec.js`)

86 passed (1.6m), exit 0 (full output in `docs/plans/threads-sidebar/reports/T2.md`).

### 4. Pre-existing baseline failure in `viewer/test/app-threads.spec.js:915`

In full `app-threads.spec.js` runs, `[chromium] › test/app-threads.spec.js:915:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` failed with `Expected pattern: /You picked Not quite/`, `Received string: " Answered"`. Re-running this exact test on the unmodified base commit (`wc/e082234c5c05` prior to T1) reproduced the identical failure (`1 failed, 3 passed`). All other 199/200 tests in `app-threads.spec.js` passed.

### 5. User Guide `Source:` line and anchor verification

Verified every `viewer/pages/(threads.html|thread.html|threads.js|app.css)` citation in `docs/guide/threads.md` and `docs/guide/handoffs.md`, plus `viewer/app/views.js:35` and `docs/guide/README.md` anchor `#how-do-i-collapse-projects-search-or-sort-the-thread-list` (exit 0; full output in `docs/plans/threads-sidebar/reports/T3.md`).

### 6. Pre-push full run (`bash test-support/full-run.sh` on verified commit `59e300a7564a939d56f0b84f7c582edaf3314013`)

```text
commit 59e300a7564a939d56f0b84f7c582edaf3314013
suite viewer-browser exit 1 seconds 714
suite viewer-node exit 0 seconds 183
suite machine exit 0 seconds 184
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 51
suite sudo-helper exit 0 seconds 10
```

`viewer-browser` passed 2318 tests (46 skipped) and failed 3 tests, every one confirmed already failing with the same error on the comparison commit `1954d23b63506510e9392cb692b10ad3dae3c185`:

1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — `Test timeout of 30000ms exceeded` / `Error: page.unrouteAll: Target page, context or browser has been closed` (confirmed identical failure on `1954d23b63506510e9392cb692b10ad3dae3c185`: `.col-list` at `z-index: 10` intercepts clicks on `.aside-list-item` inside `.thread-head` at `z-index: 9`).
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — `Test timeout of 30000ms exceeded` with `.col-list` intercepting pointer events on `getByRole('button', { name: /Aside 1 ·/ })` (confirmed identical failure on `1954d23b63506510e9392cb692b10ad3dae3c185`).
3. `[chromium] › test/app-threads.spec.js:915:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `Expected pattern: /You picked Not quite/`, `Received string: " Answered"` (confirmed identical failure on `1954d23b63506510e9392cb692b10ad3dae3c185` by verifier attempt 1).

## Known gaps / residual risks

- Accepted Risks recorded in `PLAN.md` (same-millisecond multi-tab `localStorage` toggle race; unsaved collapse state overwritten by another tab's sort `storage` event if `localStorage.setItem` failed).
- Pre-existing failure on Chromium phone viewport in `viewer/test/app-threads.spec.js:915` (`S4: a double tap sends one press...`), confirmed present on base commit prior to this feature.

## Remediation rounds

None — Verification Attempt 1 (`claude / claude-opus-5-5`) returned `VERDICT: PASS` with 0 gaps and 0 rare paths accepted.

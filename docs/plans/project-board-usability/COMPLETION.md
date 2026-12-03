---
slug: project-board-usability
date: 2026-12-02
implemented-by: standard / gpt-6.1-terra (T1, T3), standard / gpt-6.1-terra --effort high (T2)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3, R1)
---

# Completion Report — Project board search and quick manage

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Search bar in `.board-toolbar` with `.board-search`, `<input type="text">` (`aria-label="Search threads"`, `placeholder="Search threads…"`), and clear button (`aria-label="Clear search"`, `×`) visible when non-empty | this run | `viewer/pages/project-board.js:115-119`, `viewer/pages/views.css:450-453`, `viewer/pages/views.css:477` | `viewer/test/app-project-board.spec.js:175` |
| Clear button resets `searchQuery`, clears `searchExpanded`, re-renders immediately, and returns focus to the search input | this run | `viewer/pages/project-board.js:117` | `viewer/test/app-project-board.spec.js:175` |
| Case-insensitive substring matching across `item.title`, group display name (including `'Ungrouped'`), priority lane label (`Active`, `Up next`, `Backlog`, `Someday`), and displayed status label (`Needs you`, `Saved for later`, stage) | this run | `viewer/pages/project-board.js:155-156` | `viewer/test/app-project-board.spec.js:175`, `viewer/test/app-project-board.spec.js:192` |
| Search composes with opposite-dimension `filter` chip when Quick manage is OFF; active search applies immediately after a move | this run | `viewer/pages/project-board.js:154-156` | `viewer/test/app-project-board.spec.js:175`, `viewer/test/app-project-board.spec.js:236` |
| Column counts (`span.board-count`) reflect visible items (filtered by filter + search, excluding picked phone card); filter chips keep total counts | this run | `viewer/pages/project-board.js:151-152`, `viewer/pages/project-board.js:164`, `viewer/pages/project-board.js:169` | `viewer/test/app-project-board.spec.js:175`, `viewer/test/app-project-board.spec.js:278` |
| Empty column text reads `'No matching threads'` when search is non-empty, `'No threads'` otherwise | this run | `viewer/pages/project-board.js:166` | `viewer/test/app-project-board.spec.js:175` |
| Phone search expansion (`<=600px`): transient `searchExpanded` map auto-expands columns with matches, allows manual chevron toggle without mutating `expanded`, and restores `expanded` on clear | this run | `viewer/pages/project-board.js:117`, `viewer/pages/project-board.js:158`, `viewer/pages/project-board.js:163` | `viewer/test/app-project-board.spec.js:271` |
| Input & focus preservation: `.board-search` DOM node and input focus/selection preserved across foreground and background renders; open/dirty `.board-create` and `.board-manage-panel` forms preserved on background polls and search-driven redraws while `mutate()` redraws rebuild cleanly | this run | `viewer/pages/project-board.js:106-107`, `viewer/pages/project-board.js:190` | `viewer/test/app-project-board.spec.js:206`, `viewer/test/app-project-board.spec.js:8` |
| State reset on `mount()` (project switch) and `unmount()` (`searchQuery`, `searchExpanded`, `quick`, `pickedId`, `pendingMoves`) | this run | `viewer/pages/project-board.js:46-54`, `viewer/pages/project-board.js:193-196` | `viewer/test/app-project-board.spec.js:220`, `viewer/test/app-project-board.spec.js:271` |
| Quick manage toggle (`aria-pressed`) in `.board-toolbar`: turning ON resets `filter = 'all'` and `managing = false`, hides `.board-filters`, shows `.board-qm-hint` (desktop/phone × topic/priority × picked/unpicked), adds `.quick-manage`; turning OFF cancels gestures/timers, clears `pickedId`, restores normal full cards | this run | `viewer/pages/project-board.js:120`, `viewer/pages/project-board.js:145-146`, `viewer/pages/project-board.js:188`, `viewer/pages/views.css:454-457`, `viewer/pages/views.css:478-479` | `viewer/test/app-project-board.spec.js:220` |
| Compact Quick manage cards in both By topic and By priority: drag grip (hidden on `<=600px`), title, single status pill, `.board-foot` omitted; `data-col-id` on columns/cards and `data-item-id` on cards | this run | `viewer/pages/project-board.js:161`, `viewer/pages/project-board.js:170`, `viewer/pages/views.css:458-461`, `viewer/pages/views.css:481` | `viewer/test/app-project-board.spec.js:220`, `viewer/test/app-project-board.spec.js:236`, `viewer/test/app-project-board.spec.js:290` |
| Unified gesture poll & redraw deferral from `pointerdown` through completion/cancel for all background polls and settled `PUT`/`POST`/`DELETE` / `Start →` error redraws | this run | `viewer/pages/project-board.js:25-26`, `viewer/pages/project-board.js:35-45`, `viewer/pages/project-board.js:180` | `viewer/test/app-project-board.spec.js:236` |
| Full teardown on `unmount()`, `mount()`, `mode` switch, Quick manage off, and `matchMedia('(max-width: 600px)')` change (redrawing with `render(true)` only when Quick manage is ON) | this run | `viewer/pages/project-board.js:46-54`, `viewer/pages/project-board.js:101-102`, `viewer/pages/project-board.js:193-196` | `viewer/test/app-project-board.spec.js:290` |
| Shared `pendingMoves` optimistic move reconciliation & per-card lock (`.saving`, disabled normal `<select>`, `optimistic: false` for normal `<select>` moves, `error = ''` + `data.items` update on success, immediate `prevValue` rollback + error banner on failure) | this run | `viewer/pages/project-board.js:30-45`, `viewer/pages/project-board.js:110`, `viewer/pages/project-board.js:170`, `viewer/pages/project-board.js:175-177` | `viewer/test/app-project-board.spec.js:255` |
| Desktop pointer drag-and-drop (`>600px`): `touch-action: none`, primary button, `6px` threshold, `.dragging`, floating `.board-drag-ghost`, `requestAnimationFrame` edge auto-scroll below `#app-nav`, `elementFromPoint` on `pointermove` and `scroll`, `.drop-target` + `.board-drop-cue` (`"Drop here to move to <column name>"`), `Escape`/`pointercancel`/same-column cancel, cross-column `PUT` persisting across reload and preserving untouched field | this run | `viewer/pages/project-board.js:69-86`, `viewer/pages/project-board.js:111-113`, `viewer/pages/views.css:462-465`, `viewer/pages/views.css:473` | `viewer/test/app-project-board.spec.js:236` |
| Phone hold-to-pick and hold-to-place (`<=600px`) in both By topic and By priority: `touch-action: pan-y`, `contextmenu`/`user-select`/`-webkit-touch-callout` suppression, `400ms` `.holding` pick timer (`>10px`/`pointerup`/`pointercancel` cancel), sticky `.board-picked-bar` (`top: var(--nav-h, 64px); z-index: 15`) with single status pill and tap/Escape cancel, `"Hold to place"` badge, place-only `400ms` hold on column header/body ignoring `.board-chevron`, same-column cancel, cross-column `PUT` persisting across reload | this run | `viewer/pages/project-board.js:87-100`, `viewer/pages/project-board.js:132-144`, `viewer/pages/project-board.js:161`, `viewer/pages/project-board.js:169`, `viewer/pages/views.css:466-472`, `viewer/pages/views.css:480-486` | `viewer/test/app-project-board.spec.js:278`, `viewer/test/app-project-board.spec.js:290` |
| Non-goals & boundaries: `viewer/app/boards.js`, `viewer/app/routes.js`, and board API schemas untouched; normal-mode card dropdowns and Open/Start links preserved | this run | `git diff --stat 3f02540e9a95cda39f3850cc8237e780f60aca5f..HEAD -- viewer/app/boards.js viewer/app/routes.js` (empty) | `viewer/test/project-board.test.js`, `viewer/test/app-project-board.spec.js:8-128` |
| User guide & index updated (`docs/guide/projects-and-tools.md` including remapped `Source:` line references, and `docs/guide/README.md`) | this run | `docs/guide/projects-and-tools.md:17-29`, `docs/guide/README.md:66` | Verified all 43 `Source:` line references against current tree (`docs/plans/project-board-usability/reports/T3.md`) |

## Deviations from plan

None.

Implementation choices made within the Spec are logged in `docs/plans/project-board-usability/PLAN.md` (`## Log`):
- `viewer/pages/views.css`: topic column minimum width set to `200px` so four columns fit cleanly at the `1280×800` desktop mockup viewport.
- `viewer/pages/project-board.js`: `12px` per-frame edge-scroll increment and `(clientX + 12, clientY + 12)` floating ghost offset.
- `viewer/test/app-project-board.spec.js`: API-seeded isolated projects per test for parallel Playwright workers; real mouse pointer events at the phone viewport to exercise pointer handlers in both Chromium and Firefox.
- `docs/guide/projects-and-tools.md` & `docs/guide/README.md`: heading and index entry updated to `How do I search and manage the Projects Board?`.

## Routers

None — this change moved no ownership between directories. `viewer/AGENTS.md:64` already names `pages/project-board.js` as the Projects page Board tab and remains accurate.

## Validation evidence

All four Spec validation commands run on the merged tree (`5949fd288`):

### 1. `node --test viewer/test/project-board.test.js`
```text
✔ board reads defaults, exact schema, ordering and status without writes (137.878821ms)
✔ group CRUD and atomic board moves through HTTP and store (184.976438ms)
✔ browser stub lane is protected, opening preserves group and archive hides placement (335.24378ms)
✔ project identities, invalid targets and status are resolved without migration writes (76.033831ms)
✔ created stubs and restart paths receive their intended lanes (778.630959ms)
✔ agent start and failed launch retain up next; failed stub launch moves to active (734.26141ms)
ℹ tests 6
ℹ suites 0
ℹ pass 6
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2344.740987
```

### 2. `node --test machine/test/name-guard.test.js`
```text
✔ detector recognizes name checks across lines (5.995178ms)
✔ tool names do not dispatch outside connectors (213.661886ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 268.502188
```

### 3. `npm --prefix viewer run test:browser -- browser.spec.js`
```text
> agent-graph-viewer@1.0.0 test:browser
> playwright test --reporter=list browser.spec.js

Running 122 tests using 2 workers
...
  122 passed (51.5s)
```

### 4. `npm --prefix viewer run test:browser -- app-project-board.spec.js`
```text
> agent-graph-viewer@1.0.0 test:browser
> playwright test --reporter=list app-project-board.spec.js

Running 32 tests using 2 workers
...
  ✓  28 …es in both modes, supports chevrons and tears down at breakpoint (6.6s)
  ✓  31 …stures › phone pick bar cancels by tap and Escape without saving (2.3s)
  ✓  32 …es in both modes, supports chevrons and tears down at breakpoint (7.0s)
  32 passed (30.4s)
```

### 5. Visual mockup verification (T1)
Built screenshots captured at the exact mockup viewports (`1280×800` desktop normal, `1280×800` desktop Quick manage, `390×844` phone Quick manage picked) and posted as `image` cards comparing against `mockup-board-desktop-normal`, `mockup-board-desktop-quick-manage`, and `mockup-board-phone-quick-manage-v2` (card IDs `6232bf1d...`, `cbd1d30a...`, `ff48b95e...`).

### 6. Pre-push full test run

Command: `bash test-support/full-run.sh <scratch>/full-run-logs` on verified commit `4e8f32c92b6011e3c8528e8c507056cec500d950`:

```text
commit 4e8f32c92b6011e3c8528e8c507056cec500d950
suite viewer-browser exit 1 seconds 818
suite viewer-node exit 0 seconds 164
suite machine exit 0 seconds 233
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 22
suite install exit 0 seconds 53
suite sudo-helper exit 0 seconds 9
```

**Baseline confirmation on comparison commit (`3f02540e9a95cda39f3850cc8237e780f60aca5f`):**
`viewer-browser` passed 2398 tests (46 skipped) and failed 7 unrelated tests. Re-running those exact 4 spec locations (`npm --prefix viewer run test:browser -- app-asides.spec.js:51 app-hidden-tabs.spec.js:79 app-threads.spec.js:959 background-rendering.spec.js:285`) against an isolated checkout of `3f02540e9a95cda39f3850cc8237e780f60aca5f` reproduced all 7 failures with the exact same errors:

1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — `Test timeout of 30000ms exceeded` (`page.unrouteAll: Target page, context or browser has been closed` at `app-asides.spec.js:87`).
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — `Test timeout of 30000ms exceeded` (`<button type="button" class="group-toggle" aria-expanded="true">` intercepts pointer events on `Aside 1`).
3. `[chromium] › test/app-threads.spec.js:959:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `expect(locator).toHaveText(/You picked Not quite/)` failed (`Received string: " Answered"` at `app-threads.spec.js:968`).
4. `[chromium] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 1280px` — `expect(locator('.v-group')).toHaveCount(8)` failed (`Received: 9` at `background-rendering.spec.js:291`).
5. `[chromium] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 390px` — same (`Expected: 8, Received: 9` at `background-rendering.spec.js:291`).
6. `[firefox] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 1280px` — same (`Expected: 8, Received: 9` at `background-rendering.spec.js:291`).
7. `[firefox] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 390px` — same (`Expected: 8, Received: 9` at `background-rendering.spec.js:291`).

## Known gaps / residual risks

- Accepted risk (Round 4, `PLAN.md` `## Accepted Risks`): Clearing `pendingMoves` on `unmount()` could allow a second move if the user switches Board → Work → Board and moves the same card again while the first `PUT` is still in flight and gets overtaken in the hub's write queue (rare path under `realism.md`).

## Remediation rounds

### Remediation 1 (`wc-fd891ce1f25f-worker-7`, `standard / gpt-6.1-terra`, commit `95211a948`)
- **Gap addressed:** Flaky `Element is not attached to the DOM` failure in `viewer/test/app-project-board.spec.js` (`pending move locks normal controls and failed move rolls back`) caused by starting the recovery drag while the post-failure `GET /api/boards` refresh was still in flight.
- **Fix:** Added a one-shot `gateBoardRefresh(page)` helper in `viewer/test/app-project-board.spec.js` that gates the follow-up `GET /api/boards` response and waits for the pre-refresh card DOM node to detach before starting the next gesture (applied to the failed-move rollback test and to successful moves followed by gestures without a reload).
- **Validation:** Both `--repeat-each=10` on `pending move locks normal controls and failed move rolls back` (20/20 passed across Chromium and Firefox) and full `app-project-board.spec.js` (32/32 passed across Chromium and Firefox) passed cleanly.

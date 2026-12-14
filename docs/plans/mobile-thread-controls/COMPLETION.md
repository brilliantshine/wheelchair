---
slug: mobile-thread-controls
date: 2026-12-13
implemented-by: "Standard / GPT gpt-6.1-terra"
verified-by:
  - round: 1
    lane: Gemini / gemini-4-neon
    checks: GPT / gpt-6.1-terra
  - round: 2
    lane: Gemini / gemini-4-neon
    checks: GPT / gpt-6.1-terra
---

# Completion Report — Less intrusive mobile thread buttons

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| One mobile launcher beside the Needs you link with a 44px hit area and approved artwork | this run | `viewer/pages/assistant-popup.js:105`, `viewer/pages/assistant-popup.css:71`, `viewer/pages/app.css:249` | Popup and app UI suites, 390px and 320px captures |
| Availability, selected conversation, switcher and per-conversation unread label | this run | `viewer/pages/nav.js:299`, `viewer/pages/assistant-popup.js:181`, `viewer/pages/assistant-popup.js:195` | Existing availability and unread cases plus new resize test |
| Zero and multi-digit counts, narrow navigation and sticky header offsets | this run | `viewer/pages/nav.js:162`, `viewer/pages/nav.js:170`, `viewer/pages/nav.js:187`, `viewer/pages/app.css:235` | Exact-width nav and late-availability/count cases |
| Mobile sheet and desktop panel stacking, focus, and resize persistence | this run | `viewer/pages/assistant-popup.js:105`, `viewer/pages/assistant-popup.js:668`, `viewer/pages/assistant-popup.js:675`, `viewer/pages/assistant-popup.css:77` | Popup and app UI suites |
| Search in mobile actions and direct icon where the menu is unavailable | this run | `viewer/pages/thread.js:1186`, `viewer/pages/thread.js:1194`, `viewer/pages/thread.css:1339` | Search and header menu suites, open-menu capture |
| Open, scroll, close, poll-safe focus return, and breakpoint preservation | this run | `viewer/pages/thread.js:100`, `viewer/pages/thread.js:103`, `viewer/pages/thread.js:104`, `viewer/pages/thread.js:1120` | Search and header menu suites |
| Foreground surface Escape and suppression of late Search navigation | this run | `viewer/pages/thread.js:102`, `viewer/pages/thread.js:136`, `viewer/pages/thread.js:320`, `viewer/pages/thread.js:1732` | Search foreground tests and Mockups suite |
| Search query, cancellation, off-window jump, stale retry, and independent composer jumps | this run | `viewer/pages/thread.js:109`, `viewer/pages/thread.js:136`, `viewer/pages/thread.js:320`, `viewer/pages/thread.html:83` | Search, header menu and threads suites |
| Remove mobile floating launcher offsets and clearance | this run | `viewer/pages/assistant-popup.js:105`, `viewer/pages/assistant-popup.css:70` | Mobile link hit test and latest-jump reachability |
| Approved closed 390 × 844 and 320 × 844 views and open 390 × 844 menu | this run | `viewer/pages/nav.js:170`, `viewer/pages/thread.js:1194` | Isolated integrated capture of all three approved states |
| Guide paths, index and source references | this run | `docs/guide/threads.md:26`, `docs/guide/assistant-and-project-lead.md:13`, `docs/guide/assistant-and-project-lead.md:67`, `docs/guide/README.md:10` | Guide link and source-reference checks |
| Focused browser coverage in Chromium and Firefox | this run | `viewer/test/app-assistant-popup.spec.js:524`, `viewer/test/app-thread-search.spec.js:263`, `viewer/test/app-thread-search.spec.js:299`, `viewer/test/app-thread-header-menu.spec.js:272`, `viewer/test/firefox-specs.js:23` | All three required browser commands |

## Deviations from plan

None against the approved behavior. The integrated captures use the existing wheelchair mark, thread header controls and action list. They retain the app’s typography and fixture metadata alongside the approved control placement.

## Routers

`viewer/AGENTS.md:119` describes the app-bar mount and desktop floating launcher. The pages row describes the responsive Search openers and existing panel ownership.

## Validation evidence

Check Once Built contained no rows in the approved plan.

Launcher and shared navigation, from `932ad001f`:

```text
$ npm --prefix viewer run test:browser -- app-assistant-popup.spec.js app-ui.spec.js
148 passed (5.8m)
exit 0
```

Search, menu and thread jumps, on the reviewed `e732d6d69` changes with the accepted launcher:

```text
$ npm --prefix viewer run test:browser -- app-thread-search.spec.js app-thread-header-menu.spec.js app-threads.spec.js --workers=4
488 passed (5.6m)
exit 0
```

Mockups, on the same integrated source snapshot:

```text
$ npm --prefix viewer run test:browser -- app-mockups.spec.js --workers=4
224 passed (7.3m)
exit 0
```

The worker also ran both Search commands with default parallelism and logged exit 0 in `reports/T2.md`.

Integrated captures at `09f134e8d`, from an isolated server with count 1, three agents and an unread dot:

```text
View       Viewport   Page width  App bar   Launcher hit area
Closed     390×844    390 px      53 px     44×44 px
Closed     320×844    320 px      99 px     44×44 px
Menu open  390×844    390 px      53 px     44×44 px
```

At 390px the navigation links and count share the launcher row. At 320px the links occupy the second row. The open state shows Search first in the existing actions popover. The approved artifact files match their blobs at `3a383ddb1`.

Guide validation against `09f134e8d`:

```text
unchanged endpoint references checked: 196
missing mapped references: 0
anchor OK: threads.md#how-do-i-search-a-threads-history
anchor OK: assistant-and-project-lead.md#where-do-i-open-a-project-lead
anchor OK: assistant-and-project-lead.md#how-do-i-know-the-assistant-has-something-new
```

The picker’s focused machine test, run on the integrated source and on comparison commit `7dcea8804446fd83ff06e317b233f5013e7722f8`:

```text
$ node test-support/supervised-run.js --timeout-ms 1200000 --label machine -- node --test machine/test/name-guard.test.js
not ok 2 - tool names do not dispatch outside connectors
error: Expected values to be strictly deep-equal
code: ERR_ASSERTION
Actual: viewer/pages/settings.js:2801 and :2803 (gemini comparisons)
```

Both runs returned the same assertion and source lines. `git diff --check 3a383ddb1 HEAD` passed.

### Independent verification

The accepted independent report on `b1f5a2daf68f528b3ee043d8528b89345e180d3b` returned PASS. The three browser commands reported 148, 488 and 224 passing tests across Chromium and Firefox. The thread suite passed on a complete rerun after an initial Firefox `ECONNRESET` in the import-reset fixture. The name-guard test failed with the same assertion on the comparison commit. The verifier captured and compared all three approved screens and reported no gaps. The earlier verification session ended with a waiting update. Its replacement inspected the same commit.

### Full run and later checks

The repository runner executed with five browser workers and three Node test workers after timing failures in the first run.

```text
commit 779cd38077829b24799197a0f1a2acd106878ab1
suite viewer-browser exit 0 seconds 1471
suite viewer-node exit 0 seconds 604
suite machine exit 1 seconds 803
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 17
suite install exit 0 seconds 83
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

The machine suite reported only `tool names do not dispatch outside connectors` with `ERR_ASSERTION` on the Gemini comparisons at `viewer/pages/settings.js:2801` and `:2803`. The same test and assertion reproduced at comparison commit `7dcea8804446fd83ff06e317b233f5013e7722f8` using `node test-support/supervised-run.js --timeout-ms 1200000 --label machine -- node --test machine/test/name-guard.test.js`. All other suites exited 0.

Focused checks on later commits: None. The verified revision is the full-run target.

## Known gaps / residual risks

No remaining branch regression was reported by the verifier or the repository full run. The machine name-guard assertion reproduced at the comparison commit. The discovery and HTTP handoff failures from the earlier run passed during re-verification and the final full run.

## Remediation rounds

### Round 1 — mobile phone spacing and picture height

The first repository run on the independently verified commit completed with the following summary:

```text
commit b1f5a2daf68f528b3ee043d8528b89345e180d3b
suite viewer-browser exit 1 seconds 1462
suite viewer-node exit 1 seconds 467
suite machine exit 1 seconds 738
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 79
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 32
```

The browser suite reported 13 failures. Six came from obsolete floating-launcher spacing checks, six came from picture page height changed by the shared compact navigation styles, and one was a discovery refresh timeout. The discovery case and the viewer Node HTTP handoff case passed isolated reruns at both tested revisions. The machine failure matches the name-guard assertion already present on the comparison commit.

T4 updates the existing phone tests to measure visible hit targets, verify padding through availability changes, and exercise the latest jump. T5 limits compact bar dimensions to a mounted launcher while preserving content-driven wrapping when needed. My isolated check of the two reviewed patches together produced:

```text
app-assistant-phone.spec.js: exit 0, 10 passed
app-picture-zoom.spec.js: exit 0, 91 passed, 1 skipped
app-assistant-popup.spec.js app-ui.spec.js: exit 0, 148 passed
```

The source-line map refreshed two guide pages for the navigation edits. The approved mockup files retain their approved content.

### Round 2 — independent re-verification

The verifier returned PASS at `779cd38077829b24799197a0f1a2acd106878ab1`. The three Spec browser commands passed 148, 488 and 224 tests. The retry browser files passed 265 tests with 31 skipped, and the viewer Node handoff retry passed all 11 tests. The verifier compared and reported all three approved mobile screenshots.

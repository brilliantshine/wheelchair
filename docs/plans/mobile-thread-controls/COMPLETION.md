---
slug: mobile-thread-controls
date: 2026-12-13
implemented-by: "Standard / GPT gpt-6.1-terra"
verified-by: []
---

# Completion Report — Less intrusive mobile thread buttons

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| One mobile launcher beside the Needs you link with a 44px hit area and approved artwork | this run | `viewer/pages/assistant-popup.js:105`, `viewer/pages/assistant-popup.css:71`, `viewer/pages/app.css:246` | Popup and app UI suites, 390px and 320px captures |
| Availability, selected conversation, switcher and per-conversation unread label | this run | `viewer/pages/nav.js:295`, `viewer/pages/assistant-popup.js:181`, `viewer/pages/assistant-popup.js:195` | Existing availability and unread cases plus new resize test |
| Zero and multi-digit counts, narrow navigation and sticky header offsets | this run | `viewer/pages/nav.js:162`, `viewer/pages/nav.js:170`, `viewer/pages/nav.js:183`, `viewer/pages/app.css:235` | Exact-width nav and late-availability/count cases |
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

### Full run and later checks

Pending independent verification.

## Known gaps / residual risks

Independent verification and full-run coverage remain pending. The focused picker failure above also occurs at the comparison commit.

## Remediation rounds

None at build handoff.

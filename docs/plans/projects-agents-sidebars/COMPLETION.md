---
slug: projects-agents-sidebars
date: 2026-12-05
implemented-by: Standard and Light Gemini (gemini-4-hydrogen)
verified-by:
  - round: 1
    lane: GPT / gpt-6.2-sol
    checks: Gemini / gemini-4-hydrogen
  - round: 2
    lane: GPT / gpt-6.2-sol
    checks: Gemini / gemini-4-hydrogen
---

# Completion Report — Collapsible sidebars on Projects and Agents

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Three desktop edge tabs, with divider hover and outer-edge restore | this run | `viewer/pages/projects.html:20`, `viewer/pages/agents.html:19`, `viewer/pages/agents.html:28`, `viewer/pages/views.css:231`, `viewer/pages/views.css:453` | Projects and Agents sidebar browser cases in both engines |
| Threads appearance, focus indicator, touch reveal and reduced motion | this run | `viewer/pages/app.css:149`, `viewer/pages/nav.js:38`, `viewer/pages/thread.css:535` | Keyboard, real no-hover touch, reduced motion and existing Threads collapse cases |
| Native buttons with title, current label, expanded state and controlled pane; hidden panes out of focus order | this run | `viewer/pages/nav.js:55`, `viewer/pages/projects.html:21`, `viewer/pages/agents.html:20`, `viewer/pages/agents.html:29`, `viewer/pages/views.css:232`, `viewer/pages/views.css:448` | aria, Tab, Enter and Space, and computed visibility assertions |
| Fresh-open, independent saved preferences, in-memory fallback and narrow disregard | this run | `viewer/pages/nav.js:53`, `viewer/pages/projects.js:1289`, `viewer/pages/agents.js:9`, `viewer/pages/views.css:238`, `viewer/pages/views.css:390` | Storage denial, key independence, reload, navigation and 899/900 assertions |
| Projects selection, tab, URL, expanded main and responsive project picker | this run | `viewer/pages/projects.js:1289`, `viewer/pages/views.css:231`, `viewer/pages/views.css:238` | All projects and selected project through Work, Board and Settings, 600/601 and 899/900 |
| Existing Projects stage overflow adjusts to the new width | pre-existing | `viewer/pages/projects.js:1282` | Existing feature pipeline coverage and Projects sidebar width assertions |
| Agents independent panes, main tree growth, preserved selection and focus across a poll | this run | `viewer/pages/agents.html:19`, `viewer/pages/agents.html:28`, `viewer/pages/agents.js:209`, `viewer/pages/views.css:448` | Both closed, same tree DOM on toggle, agent and Internal details, focus during visibly changed poll |
| Current package-item details through a same-lead poll; stale selection cleared; tree reachable on narrow | this run | `viewer/pages/agents.js:53`, `viewer/pages/agents.js:63`, `viewer/pages/agents.js:227`, `viewer/pages/agents.js:357`, `viewer/pages/views.css:513` | Closed details then updated poll, agent-to-package-to-narrow, no initial lead parameter, missing item |
| Lead list and archived navigation with no lead tree | this run | `viewer/pages/agents.js:232`, `viewer/pages/agents.js:237`, `viewer/pages/views.css:463` | Archived-only case starts from both panes saved closed |
| Immediate zoom and path geometry across the complementary breakpoint | this run | `viewer/pages/agents.js:12`, `viewer/pages/agents.js:203`, `viewer/pages/agents.js:303`, `viewer/pages/views.css:445`, `viewer/pages/views.css:478` | Both breakpoint directions before the next poll, zoom/pan and question-path cases |
| Terminal remains open; aligned to tree or viewport; tabs and controls reachable with tall restored or dragged dock | this run | `viewer/pages/agents.js:16`, `viewer/pages/agents.js:44`, `viewer/pages/views.css:453`, `viewer/pages/views.css:465` | Dock alignment by pane state, hit testing after drag, viewport shrink and short reload, persisted height |
| Fullscreen tabs hidden, restored on exit; existing narrow terminal navigation | this run | `viewer/pages/agents.js:41`, `viewer/pages/views.css:409`, `viewer/pages/views.css:463` | Fullscreen and Escape, existing phone terminal checks |
| Projects and Agents guide, index, affected source citations | this run | `docs/guide/projects-and-tools.md:21`, `docs/guide/agents-and-models.md:41`, `docs/guide/README.md:57`, `docs/guide/README.md:82` | Guide and source audit in T4 |
| Extended Projects and Agents coverage, both browser engines, existing Threads coverage | this run | `viewer/test/app-ui.spec.js:785`, `viewer/test/app-views.spec.js:1315`, `viewer/test/firefox-specs.js:21`, `viewer/test/firefox-specs.js:26`, `viewer/test/firefox-specs.js:30` | Acceptance suite results below and verifier's Spec command |
| Name guard and specified Playwright validation | this run | `machine/test/name-guard.test.js`, `docs/plans/projects-agents-sidebars/PLAN.md:48` | Acceptance and verifier output below |

## Deviations from plan

None. The fractional-width check uses the permitted audit because both configured browser engines rounded the probe's media viewport to 900 CSS px.

## Routers

Existing router ownership remains accurate. The shared tab behavior lives in the existing app navigation script and stylesheet. No router edits were required.

## Validation evidence

### Task acceptance

```text
T1: npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-ui.spec.js viewer/test/app-threads.spec.js
286 passed (3.8m)

T2: npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-packages.spec.js viewer/test/app-views.spec.js
28 skipped
135 passed (2.8m)

T3: npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-views.spec.js viewer/test/app-agents-decks.spec.js viewer/test/app-packages.spec.js --workers 6
34 skipped
247 passed (2.9m)

T5: npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-views.spec.js -g 'Agents sidebar collapse'
14 passed (37.8s)

node --test machine/test/name-guard.test.js
# tests 2
# pass 2
# fail 0
```

The skips above are the specs' existing browser or viewport conditions. The Chromium question-path test initially observed an empty computed stroke when the overlay was redrawn twice during initial rendering. The worker removed the extra redraw. A 12-case Chromium repeat passed after the fix, as did the independent acceptance suite.

### Fractional breakpoint

Both Chromium 151 and Firefox 153 measured the iframe element at 899.5 CSS px. Each reported `innerWidth=900`, `matchMedia('(width: 899.5px)').matches=false` and `matchMedia('(min-width: 900px)').matches=true`. The Playwright cases test both 899 and 900. The media-condition audit found that the tab rules and Projects/Agents desktop layout use `(min-width: 900px)`, the narrow layouts use its exact negation `not all and (min-width: 900px)`, and Agents uses the same desktop expression and its boolean negation in script. An unrounded 899.5 width therefore selects narrow layout and hides the edge tabs. See `viewer/pages/app.css:151`, `viewer/pages/views.css:231`, `viewer/pages/views.css:238`, `viewer/pages/views.css:390`, `viewer/pages/views.css:445`, `viewer/pages/views.css:478`, `viewer/pages/views.css:496`, `viewer/pages/views.css:508`, `viewer/pages/views.css:513` and `viewer/pages/agents.js:12`.

### Test picker

```text
$ node test-support/pick-tests.js --base 12aa1f274923d48f056c0355d2d228b7b1456302
node --test viewer/test/*.test.js
npm --prefix viewer run test:browser
node --test machine/test/name-guard.test.js
```

## Known gaps / residual risks

One rare case remains. At a desktop width with only 130–160 CSS px of height, the dock toolbar can extend below the viewport. Chromium and Firefox passed at 220px after both shrink and reload. The plan records the accepted risk. Fractional behavior was audited as described above.

## Remediation rounds

### Attempt 1

GPT checked `c1b867c6d4b3464fdbaf9ee0754b86ac1001e3f8` against comparison and picker base `12aa1f274923d48f056c0355d2d228b7b1456302`. Name guard passed (2 tests). The exact Playwright command completed with six browser workers after an interrupted two-worker run and reported 599 passed and 34 skips. See [REMEDIATION-1.md](REMEDIATION-1.md) for the short dock gap at 1280×220.

The fix shares the desktop tab offset and dock height budget in CSS and uses the computed dock cap for dragging. At the very short viewport, the tab moves up while the toolbar fits below it. In a window with less than the saved height's supported minimum, dragging the grip leaves the stored preference intact. Terminal coverage now checks both 220 and 480 CSS pixels during a resize and after reload and verifies the saved height returns after growing the viewport. The new 220 assertion failed in both browser engines with the previous rules.

```text
T6 worker acceptance
terminal alignment, tall dock bounds: 2 passed (8.8s)
Agents sidebar collapse: 14 passed (39.0s)
Final short-window drag check: 2 passed (8.3s)
```

### Attempt 2

GPT checked `46b17d237ae887b1400735c886fdd3df3e4ea714` with comparison commit `12aa1f274923d48f056c0355d2d228b7b1456302` and picker base `c1b867c6d4b3464fdbaf9ee0754b86ac1001e3f8`. Both Spec commands passed. Playwright reported 599 passed and 34 skipped in 5.5 minutes. Name guard passed with 2 tests. In both engines the 1280×220 dock controls were reachable after viewport shrink and restore, the typing switch worked, and growing the window restored the saved 588px dock height. The guide audit found both new index links and 1,068 valid citation ranges.

The verifier reported dock controls below the viewport in the 130–160px height probes. That case was accepted as rare because a desktop window of that height cannot fit the regular navigation, tabs and terminal toolbar. It was the only gap in attempt 2.

### Full-run evidence

```text
commit 46b17d237ae887b1400735c886fdd3df3e4ea714
suite viewer-browser exit 1 seconds 853
suite viewer-node exit 0 seconds 225
suite machine exit 0 seconds 198
suite test-support exit 0 seconds 38
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 53
suite sudo-helper exit 0 seconds 10
```

The browser suite exited 1 for three provider waiting-text cases in each browser. The same app-accounts spec at comparison commit `12aa1f274923d48f056c0355d2d228b7b1456302` failed in both engines with the same expected patterns and weekday-prefixed times. Only the actual clock minutes varied. The full-run rule recognizes the checked commit as covered when all failures also reproduce on the comparison commit.

```text
[chromium] › test/app-accounts.spec.js:747:3 › lead waiting line › a waiting lead shows when the provider refills

  Error: expect(locator).toHaveText(expected) failed
  Expected pattern: /^Waiting for GPT to refill, about \d/
  Received string:  "Waiting for GPT to refill, about Sun <local clock>"
[chromium] › test/app-accounts.spec.js:755:3 › lead waiting line › a waiting lead pinned to a provider names it when the lead has none

  Error: expect(locator).toHaveText(expected) failed
  Expected pattern: /^Waiting for GPT to refill, about \d/
  Received string:  "Waiting for GPT to refill, about Sun <local clock>"
[chromium] › test/app-accounts.spec.js:762:3 › lead waiting line › a waiting lead with no provider anywhere says it is waiting for room

  Error: expect(locator).toHaveText(expected) failed
  Expected pattern: /^Waiting for room, about \d/
  Received string:  "Waiting for room, about Sun <local clock>"
[firefox] › test/app-accounts.spec.js:747:3 › lead waiting line › a waiting lead shows when the provider refills

  Error: expect(locator).toHaveText(expected) failed
  Expected pattern: /^Waiting for GPT to refill, about \d/
  Received string:  "Waiting for GPT to refill, about Sun <local clock>"
[firefox] › test/app-accounts.spec.js:755:3 › lead waiting line › a waiting lead pinned to a provider names it when the lead has none

  Error: expect(locator).toHaveText(expected) failed
  Expected pattern: /^Waiting for GPT to refill, about \d/
  Received string:  "Waiting for GPT to refill, about Sun <local clock>"
[firefox] › test/app-accounts.spec.js:762:3 › lead waiting line › a waiting lead with no provider anywhere says it is waiting for room

  Error: expect(locator).toHaveText(expected) failed
  Expected pattern: /^Waiting for room, about \d/
  Received string:  "Waiting for room, about Sun <local clock>"
6 identical failing test cases after omitting the minutes on the local clock
```

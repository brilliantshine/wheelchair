---
slug: projects-agents-sidebars
date: 2026-12-05
implemented-by: Standard and Light Gemini (gemini-4-hydrogen)
verified-by: []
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
| Agents independent panes, main tree growth, preserved selection and focus across a poll | this run | `viewer/pages/agents.html:19`, `viewer/pages/agents.html:28`, `viewer/pages/agents.js:206`, `viewer/pages/views.css:448` | Both closed, same tree DOM on toggle, agent and Internal details, focus during visibly changed poll |
| Current package-item details through a same-lead poll; stale selection cleared; tree reachable on narrow | this run | `viewer/pages/agents.js:50`, `viewer/pages/agents.js:60`, `viewer/pages/agents.js:224`, `viewer/pages/agents.js:354`, `viewer/pages/views.css:512` | Closed details then updated poll, agent-to-package-to-narrow, no initial lead parameter, missing item |
| Lead list and archived navigation with no lead tree | this run | `viewer/pages/agents.js:229`, `viewer/pages/agents.js:234`, `viewer/pages/views.css:462` | Archived-only case starts from both panes saved closed |
| Immediate zoom and path geometry across the complementary breakpoint | this run | `viewer/pages/agents.js:12`, `viewer/pages/agents.js:200`, `viewer/pages/agents.js:300`, `viewer/pages/views.css:445`, `viewer/pages/views.css:477` | Both breakpoint directions before the next poll, zoom/pan and question-path cases |
| Terminal remains open; aligned to tree or viewport; tabs and controls reachable with tall restored or dragged dock | this run | `viewer/pages/agents.js:16`, `viewer/pages/agents.js:44`, `viewer/pages/views.css:453`, `viewer/pages/views.css:464` | Dock alignment by pane state, hit testing after drag, viewport shrink and short reload, persisted height |
| Fullscreen tabs hidden, restored on exit; existing narrow terminal navigation | this run | `viewer/pages/agents.js:41`, `viewer/pages/views.css:409`, `viewer/pages/views.css:462` | Fullscreen and Escape, existing phone terminal checks |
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

Both Chromium 151 and Firefox 153 measured the iframe element at 899.5 CSS px. Each reported `innerWidth=900`, `matchMedia('(width: 899.5px)').matches=false` and `matchMedia('(min-width: 900px)').matches=true`. The Playwright cases test both 899 and 900. The media-condition audit found that the tab rules and Projects/Agents desktop layout use `(min-width: 900px)`, the narrow layouts use its exact negation `not all and (min-width: 900px)`, and Agents uses the same desktop expression and its boolean negation in script. An unrounded 899.5 width therefore selects narrow layout and hides the edge tabs. See `viewer/pages/app.css:151`, `viewer/pages/views.css:231`, `viewer/pages/views.css:238`, `viewer/pages/views.css:390`, `viewer/pages/views.css:445`, `viewer/pages/views.css:477`, `viewer/pages/views.css:495`, `viewer/pages/views.css:507`, `viewer/pages/views.css:512` and `viewer/pages/agents.js:12`.

### Test picker

```text
$ node test-support/pick-tests.js --base 12aa1f274923d48f056c0355d2d228b7b1456302
node --test viewer/test/*.test.js
npm --prefix viewer run test:browser
node --test machine/test/name-guard.test.js
```

## Known gaps / residual risks

None identified during task acceptance. Fractional behavior was audited as described above.

## Remediation rounds

None at handoff to verification.

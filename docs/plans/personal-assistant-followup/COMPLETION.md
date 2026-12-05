---
slug: personal-assistant-followup
date: 2026-12-04
implemented-by: "Standard Gemini / gemini-4-hydrogen (T1, T4), Standard Claude / claude-sonnet-5-5 (T2, T3, T5)"
verified-by:
  - round: 1
    lane: "Claude / claude-opus-5-5"
    checks: "Gemini T1/T4 and Claude T2/T3/T5"
---

# Completion Report — Personal assistant fixes

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Queued assistant card presses | this run | `viewer/pages/thread.js:328`, `viewer/pages/thread.js:1384` | Authorized busy-target press asserts source and marker in `viewer/test/assistant.test.js:118`. Chromium and Firefox cover queue order, duplicate presses, reload, removal and delivery in `viewer/test/app-assistant.spec.js:193`. |
| Imported chat cutoff | this run | `viewer/app/assistant-actions.js:13`, `viewer/app/assistant-actions.js:84` | Personal-assistant cutoff, timestamp fallbacks and limit in `viewer/test/assistant.test.js:386`. Existing project-lead visibility and redaction in `viewer/test/project-lead.test.js:1032`. |
| Pop-up unread activity | this run | `viewer/app/chat.js:118`, `viewer/pages/assistant-popup.js:138`, `viewer/pages/thread.js:2569` | Fold position and latest timestamp in `viewer/test/app-chat.test.js:489`. Both views mark it seen and the project lead stays scoped in `viewer/test/app-assistant-popup.spec.js:391` and `viewer/test/app-assistant-popup.spec.js:426`. |
| Composer and list control | this run | `viewer/pages/thread.css:605`, `viewer/pages/thread.css:608`, `viewer/pages/thread.js:2506` | Phone and desktop geometry and shared composer behavior in `viewer/test/app-assistant.spec.js:327`. The saved collapsed list and project-lead reload in `viewer/test/app-ui.spec.js:347`. |
| Pinned row | this run | `viewer/pages/threads.js:187` | Color, count and search with an open Needs you item and amber dots for other rows in `viewer/test/app-threads.spec.js:1407`. |
| Closed button | this run | `viewer/pages/assistant-popup.css:17`, `viewer/pages/assistant-popup.js:166` | 129 px and right inset at both viewports in `viewer/test/app-assistant-popup.spec.js:487`. The two-conversation check asserts the project lead button keeps its sizing. |
| Desktop conversation | this run | `viewer/pages/thread.css:612`, `viewer/pages/thread.css:613` | 820 px maximum wrapper, 772 px maximum content and 14 px entry gap in `viewer/test/app-assistant.spec.js:327`, with regular and project-lead dimensions checked in the same suite. |
| Guide and index | this run | `docs/guide/assistant-and-project-lead.md:31`, `docs/guide/assistant-and-project-lead.md:37`, `docs/guide/README.md:62` | Source mapping against the integrated code commit, citation and anchor checks, and `git diff --check`. |

## Deviations from plan

None. The six original mockups remain the comparison references. The comparison cards use byte-identical copies in this plan’s `artifacts/` directory because the card renderer resolves mockups within the current plan.

## Routers

No ownership moved between directories. Existing router descriptions still apply.

## Validation evidence

Builder and acceptance reports with command output are under [reports/](reports/). The starter independently ran the implementation gates on the worker commits.

```text
$ node --test viewer/test/assistant.test.js viewer/test/project-lead.test.js
# tests 88
# pass 88
# fail 0

$ npm --prefix viewer run test:browser -- app-assistant.spec.js app-assistant-phone.spec.js app-ui.spec.js
84 passed (1.3m)

$ node --test viewer/test/app-chat.test.js
# tests 36
# pass 36
# fail 0

$ npm --prefix viewer run test:browser -- app-assistant-popup.spec.js
56 passed (1.8m)

$ npm --prefix viewer run test:browser -- app-threads.spec.js
1 failed
  [chromium] › test/app-threads.spec.js:971:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error
223 passed (3.5m)
```

On comparison commit `13e338e36c82cd0005c24c3dcf784d66d41d3d9f`, a targeted Chromium run of S4 repeated six times produced the same failure each time. It expected `/You picked Not quite/` and received `" Answered"`.

All six original mockup files and their paired copies were compared byte for byte. The assistant browser suites exercise the Spec dimensions in Chromium and Firefox.

The integrated code passed all 88 hub Spec checks. The guide check validated 12 edited files, all source citations to the changed code, and all nine index links to the assistant guide.

## Known gaps / residual risks

The Chromium S4 double-tap regression in `viewer/test/app-threads.spec.js` reproduced on the comparison commit. The test expected `You picked Not quite` and observed `Answered`. This failure predates the seven fixes.

## Remediation rounds

None.

## Integrated Spec checks

```text
$ node --test viewer/test/assistant.test.js viewer/test/project-lead.test.js
# tests 88
# pass 88
# fail 0

$ npm --prefix viewer run test:browser -- app-assistant.spec.js app-assistant-phone.spec.js app-assistant-popup.spec.js app-threads.spec.js app-ui.spec.js
1 failed
  [chromium] › app-threads.spec.js › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error
    Expected pattern: /You picked Not quite/
    Received string:  " Answered"
363 passed (6.6m)
```

The one browser failure matches the reproduced baseline failure above. The guide check found 149 citations to changed source files in bounds and resolved all nine index links to the assistant guide.


## Full verification

Claude / claude-opus-5-5 passed verification on `52902cd6132608df783ac879d767e0bcd5002baa`. The requested Gemini verifier fell back to the same Claude lane, so the duplicate session was stopped. The verifier reran the Spec, reproduced the Chromium S4 assertion at `13e338e36c82cd0005c24c3dcf784d66d41d3d9f`, and compared the six phone and desktop screens to the original mockups.

The verifier measured a 58 px empty composer at both reference sizes, 44 px phone text and send controls, 820 px desktop wrapper and 772 px content with a 14 px gap, and a 129 px closed button at both sizes. With the collapsed-list preference set, the assistant’s desktop list stayed visible and the saved preference still applied on the other threads. The pinned assistant row showed its blue dot beside the amber badge at both sizes.

```text
commit 52902cd6132608df783ac879d767e0bcd5002baa
suite viewer-browser exit 1 seconds 891
suite viewer-node exit 1 seconds 201
suite machine exit 0 seconds 209
suite test-support exit 0 seconds 40
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 23
suite install exit 0 seconds 66
suite sudo-helper exit 0 seconds 10
```

Failures reproduced on comparison commit `13e338e36c82cd0005c24c3dcf784d66d41d3d9f`:

| Full-run check | Same error on the comparison commit |
|---|---|
| `viewer/test/app-snapshot.test.js`, list matches the captured response without rereading unchanged files | Deep-equality mismatch. The response adds `board_lane: 'active'` and `show_in_threads: true` to the captured fixture's records. |
| Chromium `app-asides.spec.js`, archiving makes all aside controls read-only and hides creation controls | Test timeout at 30000 ms followed by `page.unrouteAll: Target page, context or browser has been closed`. |
| Chromium `app-hidden-tabs.spec.js`, an aside poll pauses while hidden, and a closed aside is not polled on show | The sidebar's `.group-toggle` intercepts the requested aside button click until the 30000 ms timeout. |
| Chromium `app-threads.spec.js`, S4 double tap | The `.answered-tag` expectation `/You picked Not quite/` received `" Answered"`. |
| Chromium and Firefox `background-rendering.spec.js`, Features groups Needs you and the stages into two panels (390 px and 1280 px) | The `.v-group` count was 9. The expected count was 8. |

The viewer browser suite recorded 2,536 passes and 47 skips alongside seven comparison-commit failures. The viewer Node suite recorded 1,497 passes and one comparison-commit failure. Every other suite exited 0. Full verification passed under the baseline rule. No rare paths were accepted.

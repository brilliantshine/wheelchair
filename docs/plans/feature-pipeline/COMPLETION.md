---
slug: feature-pipeline
date: 2026-12-05
implemented-by: "Antigravity / gemini-4-hydrogen (Standard and Light)"
verified-by:
  - round: 1
    lane: "GPT / gpt-6.2-sol"
    checks: "Antigravity / gemini-4-hydrogen"
  - round: 2
    lane: "GPT / gpt-6.2-sol"
    checks: "Antigravity / gemini-4-hydrogen"
  - round: 3
    lane: "GPT / gpt-6.2-sol"
    checks: "Antigravity / gemini-4-hydrogen"
---

# Completion Report — Rework the feature pipeline

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Features in Projects Work, including All projects | this run | `viewer/pages/projects.html:77` | app-views and app-ui browser specs |
| Existing stage names, order, full counts and visible threads | this run | `viewer/pages/projects.js:8`, `viewer/pages/projects.js:345`, `viewer/pages/projects.js:414`, `viewer/app/views.js:40` | app-views browser spec and status/hub tests |
| Existing filtering, item order, links, titles, status, waiting cues and relative metadata | this run | `viewer/pages/projects.js:330`, `viewer/pages/projects.js:348`, `viewer/pages/projects.js:450` | app-views and app-ui browser specs |
| Existing status API, resolution, Needs you, group repositories and Board | pre-existing | `viewer/app/views.js:24`, `viewer/app/status.js:83`, `viewer/pages/projects.html:53`, `viewer/pages/projects.html:73`, `viewer/pages/projects.html:95` | status/hub and Projects browser specs |
| Single horizontal rail at 900 px and above with compact empty stops and wrapping cards | this run | `viewer/pages/views.css:69`, `viewer/pages/views.css:72`, `viewer/pages/views.css:93` | sparse, crowded and overflow browser checks |
| Region-only horizontal overflow, visible cue and keyboard access to trailing empty stages | this run | `viewer/pages/projects.html:86`, `viewer/pages/views.css:60`, `viewer/pages/projects.js:1240` | narrow desktop browser checks |
| Heading-level overflow controls in both directions with a long list expanded | this run | `viewer/pages/projects.html:80`, `viewer/pages/projects.js:1270` | desktop overflow browser checks and two-engine probe |
| Vertical rail below 900 px with compact empty stops and page scrolling | this run | `viewer/pages/views.css:236`, `viewer/pages/views.css:238`, `viewer/pages/views.css:242` | phone browser checks |
| Empty message waits for Features and the selected project's thread index | this run | `viewer/pages/projects.js:344`, `viewer/pages/projects.js:465`, `viewer/pages/projects.html:92` | delayed index and empty scope browser checks |
| Theme tokens, text and compact layout with a saved background, concise copy | this run | `viewer/pages/background.css:19`, `viewer/pages/views.css:74`, `viewer/pages/views.css:89`, `viewer/pages/projects.html:79` | background-rendering browser spec and mockup comparisons |
| Four active items and three Done/Merged items in previews with no button at the limit | this run | `viewer/pages/projects.js:20`, `viewer/pages/projects.js:419`, `viewer/pages/projects.js:448`, `viewer/pages/projects.js:461` | crowded stage browser checks |
| Show all N, stage-specific accessible names and expanded state, Show fewer at both ends and existing order | this run | `viewer/pages/projects.js:423`, `viewer/pages/projects.js:444`, `viewer/pages/projects.js:461` | keyboard disclosure browser checks |
| Expansion remembered independently by scope and stage, including through poll and limit transitions | this run | `viewer/pages/projects.js:70`, `viewer/pages/projects.js:358`, `viewer/pages/projects.js:421`, `viewer/pages/projects.js:1043` | project switch and live refresh browser checks |
| Focus top Show fewer on expand, restore visible Show all on collapse | this run | `viewer/pages/projects.js:431` | keyboard disclosure browser checks and two-engine probe |
| Preserve focused links or toggles on polls, stage/Features fallback, leave outside focus alone | this run | `viewer/pages/projects.js:377`, `viewer/pages/projects.js:468` | refresh and empty-pipeline focus browser checks |
| Keep focus within Features when an overflow control disables or disappears | this run | `viewer/pages/projects.js:1248`, `viewer/pages/projects.js:1260`, `viewer/pages/views.css:236` | desktop overflow browser checks and two-engine resize probe |
| Desktop sparse mockup, 1440 × 900 | this run | `viewer/pages/views.css:69` | `docs/plans/feature-pipeline/reports/T1.md:19` |
| Desktop crowded mockup, 1440 × 900 | this run | `viewer/pages/projects.js:420` | `docs/plans/feature-pipeline/reports/T1.md:20` |
| Desktop crowded open mockup, 1440 × 900 | this run | `viewer/pages/projects.js:445` | `docs/plans/feature-pipeline/reports/T1.md:21` |
| Desktop overflow mockup, 1024 × 768 | this run | `viewer/pages/projects.html:80` | `docs/plans/feature-pipeline/reports/T1.md:22` |
| Phone sparse mockup, 390 × 844 | this run | `viewer/pages/views.css:238` | `docs/plans/feature-pipeline/reports/T1.md:23` |
| Phone crowded mockup, 390 × 844 | this run | `viewer/pages/views.css:243` | `docs/plans/feature-pipeline/reports/T1.md:24` |
| Phone crowded open mockup, 390 × 844 | this run | `viewer/pages/projects.js:445` | `docs/plans/feature-pipeline/reports/T1.md:25` |
| Projects Work guide, index and affected source references | this run | `docs/guide/projects-and-tools.md:13`, `docs/guide/README.md:80`, `docs/guide/threads.md:78` | guide review and reference remap |
| Spec's targeted Chromium, Firefox, artifact, status/hub and name-guard checks | this run | `docs/plans/feature-pipeline/reports/T1.md:29`, `docs/plans/feature-pipeline/reports/T2.md:51` | command evidence below |

## Deviations from plan

None. The reference art includes illustrative captions and an overflow annotation. The working Features section uses the approved concise labels and live overflow controls. The application shells and Needs you data in the captures reflect the isolated test app.

## Routers

No ownership moved. The existing viewer router still describes the responsibilities of the changed page and test files.

## Validation evidence

```text
$ node --check viewer/pages/projects.js
exit 0

$ node --test viewer/test/app-status.test.js viewer/test/app-hub.test.js
# tests 158
# pass 158
# fail 0

$ node --test machine/test/name-guard.test.js
# tests 2
# pass 2
# fail 0

$ npm --prefix viewer run test:browser -- app-views.spec.js app-ui.spec.js background-rendering.spec.js
28 skipped
202 passed (6.4m)

$ npm --prefix viewer run test:browser -- browser.spec.js
122 passed (2.0m)

$ git diff --check
exit 0
```

The 28 skips are existing viewport-specific cases. The build worker ran the three targeted browser specs together. The independent rerun reached case 201 before the command runner interrupted it. A Firefox partition covered the remainder and repeated the new pipeline scenarios, with 39 passes and four existing skips. Two additional repetitions of the narrow desktop case in each browser passed.

An isolated browser check saved a real background image, then exercised a rail with seven populated stages at 1024 px and 390 px. Chromium and Firefox both passed the compact empty-stop, scoped overflow and phone-fit checks. The two-engine resize probe also confirmed focus transfer from the overflow button to the rail and a visible collapse target.

## Known gaps / residual risks

No known gaps at implementation handoff.

## Remediation rounds

### Remediation 1

The first verifier found a timing-sensitive native keyboard scroll test and visible gaps around the dots on the phone rail. The browser assertion now sends ArrowRight at a human-paced interval and waits for the focused rail to bring the trailing empty Merged stop into view. The phone wrapper now has a transparent background so the rail runs up to each dot.

The keyboard correction is in `viewer/test/app-views.spec.js:1251`. The phone correction is in `viewer/pages/views.css:244`. The isolated capture script completed with exit 0 for all seven approved sizes and states. The worker report links the three corrected phone comparisons at `docs/plans/feature-pipeline/reports/T6.md:19`.

```text
$ npm --prefix viewer run test:browser -- app-views.spec.js -g 'narrow desktop rail' --repeat-each=3
6 passed (19.4s)

$ git diff --check
exit 0
```

### Remediation 2

The second verifier passed the previous corrections and all targeted commands. It found that the shared waiting-row alignment shrank the link of short waiting cards. The feature-card rule at `viewer/pages/views.css:90` now stretches the link across the full card interior and keeps the warning border. The regression at `viewer/test/app-views.spec.js:982` checks both the left inset and the link width. It failed in both engines on the pre-fix CSS and passed with the correction.

```text
$ npm --prefix viewer run test:browser -- app-views.spec.js -g 'sparse desktop rail'
2 passed (4.9s)

$ node --test machine/test/name-guard.test.js
# pass 2
# fail 0
```


## Full verification

Attempt 3 passed the independent comparison against all seven approved mockups and the targeted commands. The browser checks passed 202 cases with 28 existing viewport skips. The artifact check passed 122 cases, the status and hub check passed 158 cases, and the name guard passed 2 cases.

```text
commit 0ae58c871197e0c40cada98e92883666aab598d4
suite viewer-browser exit 1 seconds 879
suite viewer-node exit 1 seconds 256
suite machine exit 0 seconds 210
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 21
suite install exit 0 seconds 64
suite sudo-helper exit 0 seconds 9
```

The full run completed with 2,626 passing browser cases, 47 skips and the three Chromium failures below. The viewer Node suite reported the one snapshot failure below. All six other suites exited 0. Every failing case reproduced with the same error at comparison commit `2f5c3a72e00887103eeaaea7c4e256fc5612857c` in an isolated clone.

| Suite | Case | Comparison evidence |
|---|---|---|
| Chromium `app-asides.spec.js:51` | Archiving makes all aside controls read-only and hides creation controls | The 30-second timeout and closed-target `page.unrouteAll` error appeared on both commits. |
| Chromium `app-hidden-tabs.spec.js:79` | An aside poll pauses while hidden, and a closed aside is not polled on show | The 30-second `locator.click` timeout occurred on both commits when the Threads navigation intercepted clicks on the aside button. |
| Chromium `app-threads.spec.js:973` | S4 double tap sends one press and an elsewhere-answered card shows its answer | Both commits returned `Answered` instead of matching `You picked Not quite` within 5 seconds. |
| Node `app-snapshot.test.js:76` | List matches the captured response without rereading unchanged files | The deep-equality diffs matched. Both include extra `board_lane` and `show_in_threads` keys in the response. |

The focused baseline aside command ended with 2 failed and 8 passed. The focused baseline S4 command ended with 1 failed and 1 passed. The baseline snapshot file ended with 1 failed and 10 passed. The matching failures satisfy the repository’s Full verification baseline rule.

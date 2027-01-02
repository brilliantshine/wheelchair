---
slug: multi-project-sidebar
date: 2027-01-01
implemented-by: GPT gpt-6.2-sol (standard)
verified-by:
  - round: 1
    lane: Claude Opus
    checks: GPT gpt-6.2-sol
  - round: 2
    lane: Claude Opus
    checks: GPT gpt-6.2-sol
  - round: 3
    lane: Claude Opus
    checks: GPT gpt-6.2-sol
---

# Completion Report — Navigation across active projects

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Show the index for eligible groups in the normal active list on Threads and the desktop sidebar. Keep the assistant global and retain narrow navigation through Threads. | this run | `viewer/pages/threads.html:31`, `viewer/pages/thread.html:104`, `viewer/pages/threads.js:349-357,411-416,462-511` | Both entry points and board visibility in `viewer/test/app-project-index.spec.js:33-63`, `viewer/test/app-threads.spec.js:1708-1844` |
| Keep alphabetical project order and stable sort labels in all views. Apply the selected sort to project rows, with Working first scoped to the active list. | this run | `viewer/pages/thread-list-rules.js:15-18`, `viewer/pages/threads.js:418-425,509-511`, `viewer/pages/threads.html:28`, `viewer/pages/thread.html:101` | `viewer/test/thread-list-rules.test.js:11`, `viewer/test/app-threads.spec.js:1642-1684`, `viewer/test/app-project-index.spec.js:176-237` |
| Retain canonical identity and label disambiguation, accessible index names, two visible controls and independent overflow. On narrow Threads the index stays visible as controls scroll away. | this run | `viewer/pages/threads.js:98-109,328-339,487-508`, `viewer/pages/app.css:388-413` | Chromium and Firefox captures and interaction in `viewer/test/app-project-index.spec.js:47-87` |
| Jump directly to the heading and open folded projects. Keep selection, focus and scroll during polling and apply the specified fallback. | this run | `viewer/pages/threads.js:316-400,546-561` | `viewer/test/app-project-index.spec.js:123-174,209-214` |
| Count open work and unique Needs you threads through folds. Exclude special and finished threads from active counts, account for newer work, and give Needs you precedence over the working dot. | this run | `viewer/pages/thread-list-rules.js:20-42,61-86`, `viewer/pages/threads.js:332-339,504-507,541-543` | `viewer/test/thread-list-rules.test.js:27-82`, `viewer/test/app-project-index.spec.js:61-67,209-214` |
| Keep active package items, live Needs you items and the current thread visible in roadmap order. Share the reopened-merge rule with labels and counts. | this run | `viewer/pages/thread-list-rules.js:30-59`, `viewer/pages/threads.js:151-165,246-271` | `viewer/test/thread-list-rules.test.js:54`, `viewer/test/app-packages.spec.js:207-246,277-300`, `viewer/test/app-project-index.spec.js:210-214` |
| Retain whole-package collapse. Show a labeled total and one disclosure with nonempty Waiting, Done / archived, and Other sections. Preserve state labels, dependencies and link behavior. | this run | `viewer/pages/threads.js:151-165,178-272`, `viewer/pages/views.css:497-525` | `viewer/test/app-packages.spec.js:14-50,127-159`, `viewer/test/app-project-index.spec.js:64-75` |
| Retain disclosure and keyboard focus during use and polling. Find hidden members in search and preserve normal folds across Search and Archive. | this run | `viewer/pages/threads.js:60-66,200-225,377-400,512-561,707-715` | `viewer/test/app-project-index.spec.js:123-151,176-214` |
| Match the approved desktop compact, narrow compact and narrow disclosed layout. Use Working first as the approved default label and display actual item status and counts. | this run | `viewer/pages/app.css:388-454`, `viewer/pages/views.css:497-525`, `viewer/pages/threads.html:28`, `viewer/pages/thread.html:101` | Three approved mockup pairings, before/after captures and the six-item scenario on both surfaces |
| Document project navigation, row sort and compact disclosure. Register the smallest applicable test coverage and record ownership of the pure module. | this run | `docs/guide/threads.md`, `docs/guide/README.md`, `viewer/AGENTS.md:112`, `test-support/test-map.json:173-176` | Source checks, test picker, code checks, focused Node and browser suites |

## Deviations from plan

The Node command uses `test/thread-list-rules.test.js` because the viewer npm wrapper runs from the viewer directory and the bare filename resolves outside the test subdirectory. The built visuals use the real app shell and fixture state. The approved Working first label, actual package state labels and dependency numbers are intentional.

## Routers

The viewer router records that `thread-list-rules.js` owns pure project order, counts and package classification, and that `threads.js` owns index interaction and package disclosure.

## Validation evidence

Focused rerun at implementation revision `b2df0dd6cc05e5a749c41075dcdffc0824c45800`:

```text
node test-support/code-checks.js
code checks: passed
warning: skipped pyflakes: pyflakes is not installed

npm --prefix viewer test -- test/thread-list-rules.test.js
# tests 4
# pass 4
# fail 0

npm --prefix viewer run test:browser -- app-threads.spec.js app-packages.spec.js app-project-index.spec.js
184 passed (2.9m)
```

The integrated Chromium replay at `8d514a5b50ba3b7e98e84cb8cdfa9fdb224fed79` passed on both surfaces against the same data as the before captures. It used Enter on desktop and touch on narrow Threads to disclose the package and jump to the other project. Both controls stayed in view after scrolling to the last member. The jump opened the collapsed section without navigating away.

### Six-item Vivarium before and after

The paired desktop thread-sidebar and narrow Threads captures use the same six-item fixture before and after. In the final verifier’s baseline, the expanded Wheelchair package pushes Vivarium off both screens. The separate integrated replay also shows that the old list expands all six Vivarium rows when its section is shown. The build keeps two active members visible, reveals two waiting and two finished members with one disclosure, and keeps both index controls available before and after disclosure and while scrolling. `viewer/test/app-project-index.spec.js:33-87` exercises both real entry points. See the baseline image cards and the published approved mockup comparisons.

Check Once Built has no rows.

### Full run and later checks

The complete passing runner summary is reproduced below. The run used the repository cache and two workers each for the Node and browser runners after the earlier host saturation. The browser suite ran 72 spec files and reused 24 cached passes. Pyflakes was unavailable and skipped by the code-check suite.

```text
commit 8f2aedc392dc9a9667ad7d0105a87900c3d9a1a4
suite viewer-browser exit 0 seconds 1883
suite viewer-node exit 0 seconds 20
suite machine exit 0 seconds 0
suite test-support exit 0 seconds 90
suite sensitivity exit 0 seconds 1
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 37
```

No later focused checks were required for the documentation-only completion save. The reuse query was checked on its committed revision.

#### Earlier full run

Attempt 2 independently passed code checks, 4 Node tests, 185 browser tests, the picker-selected machine name-guard test and 21 supplemental probe cases. It confirmed the three approved layouts and the repaired open Done member using the real list payload. The subsequent full run exposed a branch regression. Its original summary follows.

```text
commit 4a4bd463b96f7f27d29c364e0d752ea5123d8f50
suite viewer-browser exit 1 seconds 2353
suite viewer-node exit 124 seconds 902
suite machine exit 0 seconds 879
suite test-support exit 0 seconds 108
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 1
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 43
```

The browser failures were the narrow chat screenshot jump and a chat-history jump. The screenshot jump failed in all eight branch repeats and passed in all four repeats at the comparison commit. The hidden list refresh wrote document scroll once on the branch and zero times on the comparison commit. The chat-history case passed an isolated rerun on each commit. The viewer Node suite passed a later retry on the same revision with 82 passing files plus 163 cache hits. See `REMEDIATION-2.md` for the follow-up. A first high-concurrency setup run was interrupted under load before it produced a summary.


## Known gaps / residual risks

None recorded.

## Remediation rounds

### Remediation 1

Independent verification on `c6957fbd2e39a6a2e34b5f7d11a8582ab70ec783` passed code checks, 4 Node tests, 184 browser tests and all three approved visual comparisons. It found a package member with an unmerged Done receipt rendered as done even though the backend listed it as open.

T2 corrected the pure classification in `viewer/pages/thread-list-rules.js:33-41`. In `viewer/test/app-project-index.spec.js:91-122`, a real list response exposes the member as owned, open and labeled Done. The compact list shows both active parts and the sidebar and roadmap both report two of six done. The worker reproduced the failure before the fix, and a separate rerun at `de712a40a4b1254a94dd08cbe79989a1d3c41fa3` passed code checks, 4 Node tests and 185 browser tests. The approved layout fixture still passes on desktop and narrow Threads in both browsers.

### Remediation 2

T3 fixed scroll ownership in `viewer/pages/threads.js:359-375,402-405`. The narrow Threads page can restore its own document scroll, and the desktop list continues to restore its independent scroll container. The narrow detail sidebar has no restoration target while hidden. The regression at `viewer/test/app-screenshot-view.spec.js:56-80` starts the smooth jump and forces a real cached list redraw in the same browser task. The pre-fix renderer read and wrote document scroll once. The fixed renderer made zero accesses, replaced the sidebar row, hid the jump control and reached the bottom.

The independent acceptance rerun at `fa22e02a246e4693639662ddfa35e36728eda2e2` passed code checks, 78 screenshot, chat and project-index browser tests in Chromium and Firefox, and all eight repeats of the exact screenshot test in Chromium. This includes the previously intermittent chat-history jump.

Round 3 independently passed on `8f2aedc392dc9a9667ad7d0105a87900c3d9a1a4`. It ran 254 focused Chromium and Firefox tests, 4 rules tests, the picker-selected machine name guard, code checks and the viewer Node retry. The independent browser probe observed redraws during three smooth jumps in both engines, with zero document scroll accesses and the bottom reached every time. It also confirmed two-project access during Vivarium disclosure and scrolling, the unmerged Done case, the three approved mockup comparisons and the matched before/after fixture.

## Verification after merging main

After PR #462 landed, three guide source-reference conflicts were resolved in PR #463's branch. The sidebar source merged cleanly. Independent verification passed on `83d2193319cfa01dd3a8c3efa58917e4e88f5273`, with 78 targeted Node tests and 209 browser tests on Chromium and Firefox. The previously approved comparisons cover the unchanged sidebar UI.

The first full run hit the viewer Node suite timeout. The second passed the browser suite again and reported one Node test file failure that passed by itself. The final full run used a separate cache directory seeded with the valid passing receipts and trace files, so other worktrees did not displace its cache entries. Pyflakes was unavailable and skipped by code checks.

```text
commit 83d2193319cfa01dd3a8c3efa58917e4e88f5273
suite viewer-browser exit 0 seconds 1
suite viewer-node exit 0 seconds 16
suite machine exit 0 seconds 1
suite test-support exit 0 seconds 75
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 32
```

---
slug: assistant-pr-merge-notices
date: 2026-12-05
implemented-by: Standard GPT 6.1 Terra workers, Light GPT 6 Luna fixture repairs and GPT 6.2 Sol sub-lead integration
verified-by:
  - round: 1
    lane: GPT 6.2 Sol
    checks: GPT 6.1 Terra workers and GPT sub-lead integration
  - round: 2
    lane: GPT 6.2 Sol
    checks: GPT 6.1 Terra workers and GPT sub-lead integration
  - round: 3
    lane: GPT 6.2 Sol
    checks: GPT 6.1 Terra workers and GPT sub-lead integration
  - round: 4
    lane: GPT 6.2 Sol
    checks: GPT 6.1 Terra and GPT 6 Luna workers and GPT sub-lead integration
---

# Completion Report — Pull request merge updates from the personal assistant

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|-----------|--------|----------------|--------------|
| 1.1 Completion identity and full expected PR set | this run | `viewer/app/completion-merges.js:7`, `viewer/app/completion-merges.js:13` | Done gate, status and multi-repo checks |
| 1.2 Accepted gate observations and serialized Done write | this run | `viewer/app/pr-gate.js:47`, `viewer/app/hub.js:319`, `viewer/app/cards.js:376` | Done gate and multi-repo validation, replay and deadline fixtures |
| 1.3 Per-PR observed-head matching and pending or conflicting evidence | this run | `viewer/app/completion-merges.js:36`, `viewer/app/completion-merges.js:93` | Completion status and raw multi-PR merge regression |
| 1.4 Historical cards with saved heads and effect deduplication | this run | `viewer/app/completion-merges.js:63`, `viewer/app/completion-merges.js:77` | Historical earlier merge and status fixtures |
| 1.5 Headless markers, import boundary and historical attribution | this run | `viewer/app/completion-merges.js:53`, `viewer/app/completion-merges.js:73` | Status, import and sweep fixtures |
| 1.6 Approved Done, status and multi-repo test command | this run | Evidence below | Targeted 1 |
| 2.1 Current sweep, terminal state, missing observations and CI | this run | `viewer/app/threads.js:834`, `viewer/app/threads.js:910` | Individual and multi-PR missing-head retry and terminal conflict fixtures |
| 2.2 Scoped legacy watchers | this run | `viewer/app/completion-merges.js:21`, `viewer/app/threads.js:875` | Legacy import, malformed newer Done and archived member sweep fixtures |
| 2.3 Locked recheck, once-per-completion card, pins and auto-merge needs | this run | `viewer/app/threads.js:919`, `viewer/app/threads.js:852`, `viewer/app/auto-merge.js:32`, `viewer/app/auto-merge.js:132` | Stale poll, concurrent poll, late Check and in-flight outcome fixtures |
| 2.4 Independent raw marker, package callback and away members | this run | `viewer/app/threads.js:889`, `viewer/app/threads.js:940`, `viewer/app/threads.js:961` | Raw multi-PR merge regression and existing package tests |
| 2.5 Approved sweep, package, handoff, CI and name guard checks | this run | Evidence below | Targeted 2 and 3 |
| 3.1 Immediate or delayed single merge notice per accepted completion | this run | `viewer/app/assistant-notices.js:28`, `viewer/app/assistant-notices.js:42` | Consecutive already-merged Done, authenticated ready then merged history and replay |
| 3.2 Queue earlier unresolved work and reuse replacement gate evidence | this run | `viewer/app/cards.js:365`, `viewer/app/cards.js:370` | Replacement gate with a newly added open PR |
| 3.3 Retire or keep watching earlier sets independently | this run | `viewer/app/threads.js:867`, `viewer/app/completion-merges.js:102` | Earlier merge after restart, in-flight poll, wrong head and historical card fixtures |
| 3.4 Earlier PR references and current completion isolation | this run | `viewer/app/assistant-notices.js:20`, `viewer/app/threads.js:879` | Actual earlier PR references and pending newer effects in multi-repo tests |
| 3.5 Notice IDs, opt-out, import baseline and authenticated storage projection | this run | `viewer/app/assistant-notices.js:55`, `viewer/app/state.js:160`, `viewer/app/routes.js:46`, `viewer/app/chat.js:190` | State save and update, assistant opt-out, restart, import and chat payload fixtures |
| 3.6 Canonical progress, package member rows and guide and card rule updates | this run | `viewer/app/status.js:80`, `viewer/app/chat.js:90`, `viewer/pages/threads.js:141`, `protocol/app/cards.md:88`, `protocol/app/cards-lead.md:224` | Chat retraction, status precedence, package browser and protocol checks |
| 3.7 Approved assistant, chat, status, Threads and browser tests | this run | Evidence below | Targeted 4 and 5 |

## Deviations from plan

None.

## Routers

`viewer/AGENTS.md` routes completion snapshots, matching and historical attribution to `viewer/app/completion-merges.js`.

## Validation evidence

### Targeted 1

`node --test viewer/test/app-done-gate.test.js viewer/test/multi-repo-projects.test.js viewer/test/app-status.test.js`

```text
1..65
# tests 65
# suites 0
# pass 65
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3385.418404
```

### Targeted 2

`node --test viewer/test/app-merged.test.js viewer/test/multi-repo-projects.test.js viewer/test/app-auto-merge.test.js viewer/test/app-packages.test.js`

```text
1..123
# tests 123
# suites 0
# pass 123
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10510.064544
```

### Targeted 3

`node --test viewer/test/app-handoff-restart.test.js viewer/test/app-pr-ci-wait.test.js machine/test/name-guard.test.js`

```text
1..28
# tests 28
# suites 0
# pass 28
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6304.80642
```

### Targeted 4

`node --test viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-status.test.js viewer/test/app-thread-list.test.js viewer/test/app-done-gate.test.js viewer/test/app-merged.test.js viewer/test/protocol-rules.test.js`

```text
1..179
# tests 179
# suites 0
# pass 179
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14761.518898
```

### Targeted 5

`npm --prefix viewer run test:browser -- app-packages.spec.js`

```text
  ✓   9 [chromium] › test/app-packages.spec.js:152:1 › archived packages are ordered and read only (951ms)
  ✓  10 [chromium] › test/app-packages.spec.js:176:1 › member chip waits for coordinator summary before deciding ownership (617ms)
  ✓  11 [chromium] › test/app-packages.spec.js:196:1 › local package rows prefer newer canonical verification over a previous merge (760ms)

  11 passed (15.6s)
```

## Known gaps / residual risks

The plan's accepted risk covers an old malformed Done hiding a Done-stage import when no usable Done survives. A usable legacy multi-repo Done behind a malformed Done still needs one complete successful sweep for its fallback effects. This release retains the existing package callback path. The separate Package finish notices thread owns coordinator status, dependencies, archive, finishing and callback recovery.

## Remediation rounds

### Attempt 1

The independent verifier checked `7c50a2aea3adf8f0c0d93da51819f66a64032201`. The hub reported “Could not avoid gpt; using gpt.” The verifier ran all approved targeted commands and found three gaps in merge observation and legacy coverage. The starter independently found the package-search regression in Chromium and Firefox and reproduced both passes at the comparison commit. The four issues and exact retries are recorded in `REMEDIATION-1.md`.

### Remediation 1

The watcher combines saved terminal per-PR observations for the exact completion with fresh observations. This retains a known conflicting head when one lookup is unavailable without borrowing evidence for a different accepted completion. A no-stage import keeps its watcher when there is no usable later Done. Historical system merged cards remain raw reporting evidence when their primary URL is reused, including older cards without a stored system flag. A package row requires an accepted Done boundary before newer canonical work takes precedence over an existing package merge marker.

The starter reran the remediation workers' checks on their committed tips. R1 passed 128 sweep, Done gate, status and package tests and 28 handoff, CI and name guard tests. R2 passed the existing package-search regression in Chromium and Firefox, 12 package Chromium tests, and the Threads list tests. The initial regression and the passes at the comparison commit are recorded in `REMEDIATION-1.md`.

### Attempt 2

The independent verifier checked `04dbfd0dd5aaa4ed1d9e6add6171bac3f48ab740` and confirmed all four original remediation cases. The hub again selected GPT when asked to avoid it. The five approved commands passed with 66, 126, 28 and 181 Node tests and 12 Chromium tests. The original package-search fixture passed in Chromium and Firefox. The verifier identified an older auto-merge attempt that could add a failure need after its completion merged and a handed-off row still showing its local stage. It also identified the accepted rare path for legacy fallback observations described above. The starter corrected an existing hub fixture that still expected newer progress to be unpinned. Details are in `REMEDIATION-2.md`.

### Remediation 2

The auto-merge writer saves an attempt's outcome and checks matching evidence for the attempted completion before adding a failure or held need. The Threads row uses item ownership so that a handed-off member keeps its carried package stage. The hub fixture now checks both stale and newer progress against a real Done boundary.

The starter reran 65 auto-merge and multi-repo tests, 144 hub tests, 12 package Chromium tests and the original package-search test in Chromium and Firefox. The multi-repo Done card's raw PR rows also passed their focused Chromium and Firefox check.

### Attempt 3 and full-run remediation

The independent verifier passed `bf0cc34694e5f033a9b774a9b89077d307aeba7d` on all approved targeted commands and both prior retry commands. The full run at that SHA surfaced two must-fix test fixtures. The focused Features check passed on phone and desktop in Chromium and Firefox after matching evidence was added. The Windows bridge check passed all 21 tests after waiting for the copied bytes. The failed full-run summary, baseline reproductions and fixture fixes are recorded in `REMEDIATION-3.md`.

### Attempt 4

The independent verifier passed `4f2815d4aedc9c715c48eaf9741330a33f93e373`. Its five approved commands passed with 66, 127, 28 and 181 Node tests and 12 Chromium tests. The four Features status variants, 21 Windows bridge tests, original package-search test in Chromium and Firefox, and corrected hub progress fixture also passed. The hub selected GPT for the verifier when asked to avoid that provider.

## Pre-push full run

`bash test-support/full-run.sh /tmp/wc-merge-notices.yK4Eqz/full-4f2815d4a`

```text
commit 4f2815d4aedc9c715c48eaf9741330a33f93e373
suite viewer-browser exit 1 seconds 800
suite viewer-node exit 1 seconds 213
suite machine exit 0 seconds 201
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 54
suite sudo-helper exit 0 seconds 10
```

The run completed all eight suites on the named commit. The six suites other than viewer Node and browser exited zero, including the Windows stop-sync test. All four Features grouped-status variants passed. The viewer Node suite passed 1,579 tests and the browser suite passed 2,560 tests with 47 skipped. The nine remaining failures reproduced at comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44` in an isolated checkout. These matched failures satisfy the project's full-run acceptance rule.

| Baseline case | Matching error | Comparison evidence |
|---|---|---|
| `app-snapshot.test.js` list matches the captured response | Deep equality failed on added `board_lane: active` and `show_in_threads: true`. | `/tmp/wc-merge-notices.yK4Eqz/snapshot-baseline.log` |
| Chromium `app-asides.spec.js` archive controls | 30-second timeout followed by `page.unrouteAll: Target page, context or browser has been closed`. | `/tmp/wc-merge-notices.yK4Eqz/aside-baseline.log` |
| Chromium `app-hidden-tabs.spec.js` aside polling | `locator.click` timeout on Aside 1 because the Threads sidebar intercepted pointer events. | `/tmp/wc-merge-notices.yK4Eqz/aside-baseline.log` |
| Chromium `app-threads.spec.js` phone double tap | Expected `You picked Not quite` and received `Answered`. | `/tmp/wc-merge-notices.yK4Eqz/second-baseline.log` |
| `background-rendering.spec.js` Features panels, both widths in Chromium and Firefox | Expected eight `.v-group` elements and received nine. | `/tmp/wc-merge-notices.yK4Eqz/second-baseline.log`, `/tmp/wc-merge-notices.yK4Eqz/second-baseline-firefox.log` |
| Firefox `browser.spec.js` legacy verdict fields | The route callback at line 2447 received `route.fetch: connect ECONNREFUSED` on its isolated graph server. It reproduced twice across 36 focused runs with six workers constrained to four CPUs. | `/tmp/wc-merge-notices.yK4Eqz/legacy-verdict-baseline-parallel.log` |

The lead receives the branch for PR readiness. Collin requested a full-run summary for the exact final push commit. The lead records Done and runs that check on the resulting clean tip before pushing.

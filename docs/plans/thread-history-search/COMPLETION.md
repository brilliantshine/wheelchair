---
slug: thread-history-search
date: 2026-12-12
implemented-by: Standard GPT gpt-6.1-terra (server and browser)
verified-by:
  - round: 1
    lane: Gemini gemini-4-neon
    checks: Standard GPT gpt-6.1-terra server and browser implementation
---

# Completion Report — Search inside a thread

## Spec coverage

| Spec item | Origin | Implementation | Validation |
|---|---|---|---|
| Phone and desktop opener, stable panel, labeled form, keyboard/focus, and search states | this run | `viewer/pages/thread.html:64`, `viewer/pages/thread.js:102`, `viewer/pages/thread.js:108` | Search browser spec in Chromium and Firefox, exact viewport capture pairs |
| Published user and lead texts across the import window, including visible answers | this run | `viewer/app/compact.js:74`, `viewer/app/compact.js:163` | `viewer/test/chat-search.test.js:28` and imported gallery case `viewer/test/app-chat.test.js:2592` |
| Trimmed literal input, Unicode simple folding, original-case excerpts, order, cap, overflow and distinct row identities | this run | `viewer/app/routes.js:1308`, `viewer/app/chat-search.js:4`, `viewer/app/chat-search.js:12`, `viewer/app/chat-search.js:24` | `viewer/test/chat-search.test.js:6`, `viewer/test/chat-search.test.js:18`, `viewer/test/chat-search.test.js:79`, `viewer/test/app-chat.test.js:2849` |
| Shared display text for attachments and Markdown, publication before extraction, independent credential scans, and text-node excerpts | this run | `viewer/pages/attachment-body.js:3`, `viewer/pages/md.js:352`, `viewer/app/compact.js:169`, `viewer/pages/thread.js:126` | `viewer/test/chat-search.test.js:28`, `viewer/test/chat-search.test.js:55`, `viewer/test/chat-search.test.js:62`, existing Markdown suite |
| Exact target, off-window jump, revision and import guards, search retry and cancellation | this run | `viewer/pages/thread.js:119`, `viewer/pages/thread.js:134`, `viewer/pages/thread.js:315` | Real endpoint duplicate, delayed-window, stale, import and selected-bubble tests in `viewer/test/app-thread-search.spec.js` |
| History pagination, keyed row windows and historical links | pre-existing on `5d35a8364` | `viewer/app/compact.js:45`, `viewer/app/compact.js:186`, `viewer/pages/thread.js:255`, `viewer/pages/thread.js:315` | Existing chat stability, handoff and header suites and off-window search regression |
| Authenticated, explicit no-store compact search without conditional-response variant work | this run | `viewer/app/routes.js:1308`, `viewer/app/chat-cache.js:399`, `viewer/app/chat-cache.js:465` | `viewer/test/app-chat.test.js:2849` verifies regular and assistant agreement and conditional responses. Stable ETag test includes the post-search 304 and unchanged cache variants |
| Shared ordered timeline, revision index and sequencing | this run | `viewer/app/chat-cache.js:403`, `viewer/app/compact.js:162`, `viewer/app/hub.js:758` | Same-revision route fixtures, search pagination and ordinary client poll tests |
| Server matcher separate from publication, navigation and poll request state | this run | `viewer/app/chat-search.js:24`, `viewer/app/compact.js:163`, `viewer/pages/thread.js:108` | Lazy candidate iteration test and source review of both request paths |
| API, router, thread guide and guide index | this run | `viewer/app/API.md:21`, `viewer/AGENTS.md:87`, `docs/guide/threads.md:24`, `docs/guide/README.md:10` | Reviewed against the published search boundary; remapped existing guide citations to the same source |
| Exact phone and desktop mockups | this run | Search controls in `viewer/pages/thread.html:64` and their styles in `viewer/pages/thread.css` | Phone 390 × 844 and desktop 1440 × 900 compared to each approved artifact in order, as recorded in [T3](reports/T3.md) |
| Report-only case-sensitive engineering exercise | this run | [T2](reports/T2.md) and the pilot section below | Scrubbed export, branch boundary review and scored checks |

## Deviations from plan

The closed opener sits with the existing jump controls so it remains available at the bottom of a long thread. Opening moves that same button to the inline position above the approved search panel. The close control uses the app's taller hit area. The search fixtures' header and surrounding chat chrome differ from the mockup fixture.

## Routers

`viewer/AGENTS.md` records the compact search owner, the matcher, the chat Markdown and attachment helpers, and the thread page search controller and navigation.

## Validation evidence

Server task output and source cases are in [T1](reports/T1.md). Browser task output and captures are in [T3](reports/T3.md).

### Check Once Built

| # | Integrated outcome |
|---|---|
| 1 | Passed in Chromium and Firefox on the integrated code. A successful HTTP 200 row response was held during each close and query-edit action. Releasing it preserved the resulting scroll position, focus and installed row keys. `viewer/test/app-thread-search.spec.js:94`. |
| 2 | Passed in Chromium and Firefox on the integrated code. The old bubble remained drawn during text selection when the poll received altered text under the same key. Opening the hit redrew the bubble and focused the updated text. `viewer/test/app-thread-search.spec.js:124`. |

### Focused commands and final-path picker

Focused Node results on the integrated source:

```text
npm --prefix viewer test -- test/app-chat.test.js
exit 0, tests 93, pass 93, fail 0

npm --prefix viewer test -- test/chat-search.test.js
exit 0, tests 6, pass 6, fail 0

npm --prefix viewer test -- test/markdown.test.js
exit 0, tests 8, pass 8, fail 0

npm --prefix viewer test -- test/app-comparison-fallback.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-verifier-delivery.test.js
recheck exit 0, tests 42, pass 42, fail 0
```

The first integrated comparison Node run failed in `two real threads progress across a failed event relay and replay one committed completion` with `B did not progress while A relay failed`. The exact command passed on rerun after the wider browser commands had nearly finished.

Focused browser evidence on the final viewer code:

```text
npm --prefix viewer run test:browser -- test/app-thread-search.spec.js
exit 0, 24 passed

npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js test/app-handoff.spec.js test/app-thread-header-menu.spec.js test/app-thread-search.spec.js
Starter: Playwright reported 313 passed. The outer tool shell exited 143.
Independent verifier: exit 0, 313 passed.

npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-spot-comment.spec.js
Starter: Playwright reported 313 passed and 1 skipped. The outer tool shell exited 143.
Independent verifier: exit 0, 313 passed, 1 skipped.
```

Final path selection from `node test-support/pick-tests.js --base bf1eb3150e30618012ea6a2d364c184764c3229b` selects all nine suites. The full run covers those whole-suite selections.

The specifically planned machine check ran on the feature and on the comparison commit `bf1eb3150e30618012ea6a2d364c184764c3229b`.

```text
node test-support/supervised-run.js --timeout-ms 1200000 --label machine -- node --test machine/test/name-guard.test.js
exit 1 in both checkouts
not ok 2 - tool names do not dispatch outside connectors
viewer/pages/settings.js:2801 and viewer/pages/settings.js:2803
```

Both failures report the same `gemini` provider-name comparisons in the unchanged Settings source.

### Full run and later checks

Independent verification on `7c7ab8e0f4300bf12a394308c9aa8347a58b91c0` returned PASS. It confirmed both Check Once Built rows, both mockups, and no text extraction or matching on ordinary polling. It repeated all named Node and browser commands, including the machine name-guard baseline comparison.

The starter's supplemental combined browser run reported 625 passed, 1 skipped and one timeout in the Chromium historical jump-to-latest test. That exact test subsequently passed five isolated repetitions on each revision. The independent verifier's named browser commands both exited 0.

Full-run summary:

```text
commit 7c7ab8e0f4300bf12a394308c9aa8347a58b91c0
suite viewer-browser exit 1 seconds 1600
suite viewer-node exit 1 seconds 645
suite machine exit 1 seconds 807
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 88
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

The run meets repo-law coverage because every failing check was reproduced on the comparison commit.

Comparison commit `bf1eb3150e30618012ea6a2d364c184764c3229b`, tested in an isolated scratch clone:

- **Viewer Node.** `viewer/test/app-follow-through-consent.test.js`, “R14 completed thread requires the exact follow-up decision before mutation”, reported `timed out waiting for condition` in `f.receipt` from line 727 on both revisions. The baseline reproduced on the fourth isolated repetition under concurrent full-run load. The entire baseline file and earlier isolated repetitions passed.
- **Viewer browser.** The four `lead waiting line` cases in `viewer/test/app-accounts.spec.js:749–776` expected a digit directly after “about”. When the simulated refill crossed local midnight, both revisions rendered a weekday before the time and failed the same text assertions. The separate baseline reproductions matched those four cases in Chromium and Firefox.
- **Machine.** `machine/test/name-guard.test.js`, “tool names do not dispatch outside connectors”, failed on the same unchanged `gemini` comparisons at `viewer/pages/settings.js:2801` and `viewer/pages/settings.js:2803` on both revisions.

Focused checks on later commits: none required by the reuse query for the completion-report change.

## Known gaps and residual risks

- The approved rare risk remains for a previously cached page when its revision index entry is evicted. Search offers a retry.
- The worker's initial comparison checkpoint could not copy its two image sources. The starter inspected the captures locally. The verifier supplied a second pair at the approved sizes, and both images were published.

## Engineering pilot

The fixed exercise used one mixed-case fixture with an older result and an optional, unchecked case-sensitive control. The trial applies to integrated revision `7f359ccf7b3b82042055caa25a0219a541182f7e`. [T2](reports/T2.md) is the branch's only trial deliverable. The committed path list and scratch diff confirmed that the option stayed in the export.

| Check | Final score | Evidence |
|---|---|---|
| Find it | **Pass** | The timestamped pre-edit note identified the matcher and every production path the trial later edited. The scrubbed archive matched a fresh export after its documented exclusions, and the discovery note disclosed its searches and reads. The worker provisionally marked this fail because it also listed `app-chat.test.js` among affected tests. That file exercised the existing route contract in both runs and needed no edit. It was a relevant verification path. |
| Change it | **Pass** | The scratch diff chose the regular expression flags in `chat-search.js`. The route validated the option, the compact search branch forwarded it in one line, and the existing panel sent it and invalidated old results on toggle. Candidate eligibility, revision calculation, snippets, polling and row navigation continued to use the same code. |
| Check it | **Pass** | Both executions passed 100 Node tests and 26 browser tests on the patched export. Each browser tested both settings on the same fixture and opened the older exact-case match. The projection fixture exercised original-case excerpts, visibility, import cutoff, ordering and cap in both modes. Existing route and browser fixtures covered conditional responses and navigation. |

The first Node and browser executions stopped in fixture setup because an archive has no Git metadata. The worker supplied the base revision through a scratch-local shim for the fixture's Git query. I inspected that shim and repeated the successful commands against the patched absolute path without changing the source. The rerun reported `# pass 100`, `# fail 0` and `26 passed (30.8s)`. I retained the discovery, original and recovered run logs and complete code diff through the assessment. The regular build excludes the probe.

The initial estimate placed matching and excerpt policy inside `compact.js`. The built design keeps that policy in `chat-search.js` and receives keyed public text from the compact projection. The scratch change demonstrated the boundary: the matcher owned the case choice, and the compact change only forwarded that choice. A direct implementation in the compact module remained a credible estimate. This exercise demonstrates the policy boundary and measures only the built path.

Trial effort was 3 minutes 38 seconds from worker dispatch to its report commit, including export, fixture setup recovery and initial checks. Starter review and reruns took about two more minutes. The final executions of the starter's Node and browser commands took 5.7 and 30.8 seconds respectively and ran concurrently.

## Remediation rounds

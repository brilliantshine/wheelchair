---
slug: assistant-updates
date: 2026-12-04
implemented-by: Standard GPT gpt-6.1-terra workers
verified-by:
  - round: 1
    lane: GPT gpt-6.2-sol
    checks: Standard GPT gpt-6.1-terra workers
  - round: 2
    lane: GPT gpt-6.2-sol
    checks: Standard GPT gpt-6.1-terra workers
  - round: 3
    lane: GPT gpt-6.2-sol
    checks: Standard GPT gpt-6.1-terra workers
  - round: 4
    lane: GPT gpt-6.2-sol
    checks: Standard GPT gpt-6.1-terra workers
  - round: 5
    lane: GPT gpt-6.2-sol
    checks: Standard GPT gpt-6.1-terra workers
---

# Completion Report — Automatic updates from the personal assistant

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| Eligible project threads and package coordinators, copy/import baseline and archive history | this run | `viewer/app/assistant-notices.js:29`, `viewer/app/assistant-notices.js:20` | T8 boundary and restart fixtures |
| Accepted Done card boundary and no merge or package completion trigger | this run | `viewer/app/assistant-notices.js:31`, `viewer/app/assistant-notices.js:32` | T8 boundary fixture and T9 Done/package integration |
| Distinct and combined newly actionable needs | this run | `viewer/app/assistant-notices.js:33`, `viewer/app/assistant-notices.js:46` | T1 source writes and T9 hub/package integration |
| System stall reasons and waiting/failure/preflight dedupe | this run | `viewer/app/sessions.js:390`, `viewer/app/sessions.js:903`, `viewer/app/assistant-notices.js:54`, `viewer/app/assistant-notices.js:58` | T1 recorded waits/failures and T6/T9 hub and retry integration |
| Usage limit pauses and episodes | this run | `viewer/app/assistant-notices.js:59`, `viewer/app/assistant-notices.js:63` | T1/T8 episode fixtures and T9 switch integration |
| Opt-in serialized source writes, restart retention, and no assistant wake | this run | `viewer/app/state.js:153`, `viewer/app/state.js:172`, `viewer/app/state.js:268` | T1 settings overlap/concurrent sources and T8 restart fixtures |
| Authenticated chat projection, sorting and public-record omission | this run | `viewer/app/chat.js:158`, `viewer/app/chat.js:187`, `viewer/app/routes.js:44` | T1/T8 chat/public record fixtures |
| Full chat and popup notice display, safe links, visibility-based unread IDs | this run | `viewer/pages/nav.js:18`, `viewer/pages/thread.js:2499`, `viewer/pages/assistant-popup.js:204` | T3 Chromium and Firefox coverage of both chat views |
| Exact project and machine lookup, available existing lead and rollout capability | this run | `viewer/app/project-lead.js:60`, `viewer/app/project-lead.js:71`, `machine/service.js:1037` | T7 identity and eligibility fixtures and T2 launch fixtures |
| Assistant consultation-first and project scope, information-only replies | this run | `protocol/app/assistant.md:102`, `protocol/app/project-lead.md:97` | T2 protocol assertions and T4 scoped reply integration |
| Authenticated CLI, exact matched secret identity and session/request correlation | this run | `viewer/app/wc.js:140`, `viewer/app/machine-client.js:244`, `viewer/app/consultation.js:103` | T2 CLI/relay fixtures, T7 machine matching and T4 route tests |
| One bounded waiter and queue admission; expiry, retry and skip invalid entries | this run | `viewer/app/consultation.js:50`, `viewer/app/consultation.js:61`, `viewer/app/sessions.js:634` | T4 deadline and queue-head fixtures |
| Cancellation at opt-out, project access revocation and target end; final HTTP serialization | this run | `viewer/app/consultation.js:25`, `viewer/app/consultation.js:35`, `viewer/app/consultation.js:131` | T4 opt-out, project revocation, delivery race and target-end fixtures |
| Public queue/sent/count filtering, transcript clipping and tool redaction | this run | `viewer/app/sessions.js:223`, `connectors/hub-common.js:84`, `connectors/codex/hub.js:22` | T2 transcript/activity tests and T4 public queue assertions |
| Private files and marker, neutral activity and normal restart guidance | this run | `protocol/app/assistant.md:107`, `protocol/app/project-lead.md:102`, `machine/lib/steps.js:20` | T2 protocol, machine and connector tests |
| User guide, index, routers and source citations | this run | `docs/guide/assistant-and-project-lead.md:31`, `viewer/AGENTS.md:44` | T5 heading link and source-reference audit and final remap |

## Deviations from plan

The starter tightened viewport handling for structured source notices and rechecked consultation expiry after the last asynchronous project eligibility lookup. Consultation questions are bounded at 16 KiB of UTF-8, and hidden consultation messages omit the ordinary writing-style trailer.

## Routers

`viewer/AGENTS.md` routes notice persistence and consultation delivery. `connectors/README.md` records transcript privacy coverage.

## Validation evidence

- T1 and T8 starter reruns of the assistant, chat and thread-list Node files passed 74 and 76 tests respectively.
- T2 starter reruns passed 156 machine tests and 57 protocol tests.
- T3 worker browser run passed 88. In the starter’s rerun, one existing configuration-wait assertion timed out and passed in an isolated two-browser rerun. The four new notice cases passed after integration.
- T6 starter rerun passed 236 tests. T7 starter rerun passed 64.
- T5 confirmed all 11 assistant guide index links and source citations were checked after the final remap.

`node --test viewer/test/assistant.test.js viewer/test/project-lead.test.js viewer/test/protocol-rules.test.js`

```text
1..168
# tests 168
# suites 0
# pass 168
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 39655.652033
```

`node --test viewer/test/app-hub.test.js viewer/test/app-packages.test.js viewer/test/app-balancer.test.js viewer/test/app-done-gate.test.js viewer/test/app-switch.test.js`

```text
1..236
# tests 249
# suites 0
# pass 249
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 69927.710672
```

`node --test machine/test/service.test.js machine/test/name-guard.test.js machine/test/codex-steps.test.js`

```text
1..156
# tests 156
# suites 0
# pass 156
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 91008.058446
```

`npm --prefix viewer run test:browser -- app-assistant.spec.js app-assistant-popup.spec.js --grep 'delayed older notice|notices reveal earlier unseen'`

```text
  ✓  1 [chromium] › test/app-assistant-popup.spec.js:666:1 › popup keeps a delayed older notice unread until opening reveals it (4.8s)
(Use `node --trace-warnings ...` to show where the warning was created)
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  3 [firefox] › test/app-assistant-popup.spec.js:666:1 › popup keeps a delayed older notice unread until opening reveals it (6.2s)
  ✓  4 [firefox] › test/app-assistant.spec.js:425:1 › assistant notices reveal earlier unseen history and persist when visible (5.8s)
  4 passed (14.9s)
```

## Known gaps / residual risks

The approved risk remains that a machine replay beyond the existing transport deduplication window can produce a fresh system card and a repeated notice.

A local atomic rename already started before the deadline may finish after the caller times out. The verifier reproduced one expired private queue entry and zero submissions by delaying the rename after the final eligibility and deadline check. Queue delivery discards it. PLAN.md records the accepted risk.

## Remediation rounds

### Attempt 1

The verifier checked `09264495a1c307ab7b0306f404adbfcd4d6dc2d0`. The prescribed notice, browser, consultation and machine suites passed 313, 88, 168 and 156 tests respectively. Three focused verifier fixtures exposed gaps in usage-pause boundaries, consultation admission, and queue cleanup. The starter also reproduced a pending lead launch returning the legacy restart reason. See `REMEDIATION-1.md` and the four task reports for the reproductions and fixes.

The starter reran the integrated switch suite and the focused hub regression cases after merging the fixes.

```text
# tests 14
# suites 0
# pass 14
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4451.49406
```

```text
# tests 17
# suites 0
# pass 17
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5150.238627
```

### Attempt 2

The verifier checked `20f2b1c647d2c258abd60d4dce6b7919a00c7d92`. The notice, consultation, machine and browser targets passed 315, 170, 156 and 88 tests respectively. All initial race reproductions passed. Two new focused tests identified queue publication after expiry and premature seen marking when switching the popup. See `REMEDIATION-2.md`.

The starter reproduced the publication regression check with a held staged file write and reran both targeted popup cases in Chromium and Firefox. The publication guard checks immediately before atomic rename. The popup sets the opening position before its first render.

```text
# tests 15
# suites 0
# pass 15
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1329.473492
```

```text
✓  1 [chromium] › test/app-assistant-popup.spec.js:666:1 › switching to the assistant reveals only the first unread notice (1.1s)
  ✓  2 [firefox] › test/app-assistant-popup.spec.js:666:1 › switching to the assistant reveals only the first unread notice (1.9s)
  ✓  3 [chromium] › test/app-assistant-popup.spec.js:705:1 › popup keeps a delayed older notice unread until opening reveals it (3.0s)
  ✓  4 [firefox] › test/app-assistant-popup.spec.js:705:1 › popup keeps a delayed older notice unread until opening reveals it (3.2s)

  4 passed (6.4s)
```

### Attempt 3

The verifier checked `96ccbcb31bf2195def962d690c28e3d1ee4eef68`. Both attempt 2 reproductions passed, including popup switching in both browsers and cancellation before queue publication. The verifier found that wrapped Codex shell output could carry a consultation reply into chat. T16 now correlates wrapped tool results and recognizes nested consultation tags before clipping. The starter passed the verifier's captured-format reproduction and the Codex step tests.

```text
# tests 11
# suites 0
# pass 11
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 65.820598
```

### Attempt 4

The verifier checked `c8a901a60a5813c831c9269d85f51513a28b20b3`. The required notice, browser, consultation and machine targets passed 315, 90, 171 and 157 tests respectively. The usage-limit switch check passed 14 tests, and the exact captured Codex transcript reproduced no consultation disclosure. The adjudicated result has no outstanding normal-use gaps. The artificially delayed local rename was accepted as a rare path.

### Full run on attempt 4

The full run checked `d64a1835bc7530aa88ab78de1ca3477b9b188332`. Five project removal assertions failed due to the new consultation callback. T17 restores the existing removal interface and invalidates only the matching project. The starter reran all 16 removal tests and 15 focused consultation tests successfully. `REMEDIATION-4.md` records the failed full-run commit, rerun command and comparison evidence.

### Verification attempt 5 and full rerun

The independent verifier passed commit `2793973f5cb5d5604686dc2be199301749521e6a`. The scoped removal check resolved the matching consultation before scanning threads and preserved requests for the same path on another machine and for another path on the same machine. The Spec's notice, browser, consultation and machine targets passed 315, 90, 171 and 157 tests. The failed removal file reran with all 16 tests passing.

The full suite completed. The viewer Node suite passed 1,531 tests and the browser suite passed 2,542. All eight failures matched the same tests and errors on comparison commit `f6c9962db99a3b0eb89bd5246438967f6f27e22f`: the snapshot's extra board fields, two Chromium aside timeouts, the Chromium phone double-tap assertion, and four stage-count checks across the two browsers and viewport widths. The full run meets the repository's comparison-based gate. The first run's intermittent Firefox legacy-verdict teardown failure also reproduced on the comparison commit and cleared in this rerun.

```text
commit 2793973f5cb5d5604686dc2be199301749521e6a
suite viewer-browser exit 1 seconds 787
suite viewer-node exit 1 seconds 183
suite machine exit 0 seconds 198
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 50
suite sudo-helper exit 0 seconds 9
```

### Pull request conflict repair

Merged `origin/main` at `0ff09b2ed9a119b23292fc8d644f030a681d449d` and resolved overlaps with project lead recovery, attribution, and guide citations. Verification found a deadlock when consultation dispatch read an older assistant record that needed a provider migration. Dispatch now uses the same read-only state accessor as queue admission while it holds the settings lock. The round-trip regression failed before the fix and passed afterward.

Independent verification passed at `2f68add15107ee7fbcff7d949d015317b43c9c9c`. The full run passed 1,552 viewer Node tests, 2,555 browser tests, and the machine, test-support, sensitivity, Codex, installer, and sudo-helper suites. One viewer Node failure and seven browser failures reproduced with the same errors on `0ff09b2ed9a119b23292fc8d644f030a681d449d`. These were the list snapshot, two Chromium aside timeouts, the Chromium phone double-tap assertion, and four browser stage-count checks.

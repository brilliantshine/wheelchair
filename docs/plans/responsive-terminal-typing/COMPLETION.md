---
slug: responsive-terminal-typing
date: 2026-12-13
implemented-by: GPT Heavy (gpt-6.2-sol) and GPT Standard (gpt-6.1-terra), with sub-lead integration
verified-by:
  - round: 1
    lane: Gemini 4 Neon
    checks: GPT implementation lanes
  - round: 2
    lane: Gemini 4 Neon
    checks: Integrated GPT implementation and fixture remediation
---

# Completion Report — Make terminal typing responsive

Integrated implementation under test `5edff9026eb79a5911ddf4f78855f676b9d3c6b7`. The active verification level at the end of implementation was **full**.

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
| --- | --- | --- | --- |
| One managed Typing path, with the View only and account sign-in paths preserved | this run | `viewer/pages/term-view.js:65`, `viewer/pages/terminal.js:39`, `viewer/pages/agents.js:90` | Two terminal entry points, View only and account fixtures in the approved browser gate. |
| Short coalescing window, ordered bounded batches and legacy single-key compatibility | this run | `viewer/pages/term-view.js:201`, `viewer/pages/term-view.js:277`, `viewer/app/routes.js:1547` | Mixed ordered text and key fixtures, 20-character burst plus Enter, and existing legacy proxy tests. |
| Validated payload, short hub admission, exact lifecycle and literal pane writes | this run | `viewer/app/typing.js:44`, `machine/lib/terminal-typing.js:12`, `machine/lib/terminal-typing.js:161` | Held-thread-lock fixture and isolated tmux exact-byte and split-switch checks. |
| Actual echo, one in-flight refresh, generated-input failure fencing and reconnect | this run | `viewer/pages/term-view.js:190`, `viewer/pages/term-view.js:224`, `viewer/pages/term-view.js:713` | Delayed echo and held poll, failed Enter, rotate, reconnect and retarget browser fixtures. |
| Separate first arrival, burst completion and visible echo measurements | this run | `viewer/test/app-terminal-controls.spec.js:421`, `viewer/test/app-terminal-controls.spec.js:551` | Before/after fixture table and separate hub and machine contention below. |
| Direct input at prompts and warnings, with exact scoped labeled actions | this run | `viewer/pages/term-view.js:555`, `machine/lib/lead-terminal.js:951` | Direct keyboard and on-screen key fixtures and stale scoped Back/permission tests. |
| Auth, membership and managed lifecycle fences, including preserved legacy and sign-in routes | this run | `viewer/app/typing.js:35`, `machine/lib/terminal-typing.js:47`, `machine/service.js:745` | Hub origin/identity/lifecycle tests and machine no-effect stale-input checks. |
| One Typing owner, inactivity timeout, exact cancellation and generation retirement | this run | `machine/lib/terminal-typing.js:5`, `machine/lib/terminal-typing.js:118`, `viewer/pages/term-view.js:135` | Two views, stale generation, lost response, timeout/expiry and restart fixtures. |
| Unattended chat and compaction stay out of manual control and release their atomic write before verification | this run | `machine/lib/lead-input.js:515`, `machine/service.js:3719`, `machine/service.js:3536` | Check Once Built row 1 and focused legacy, enrolled and compaction suites. |
| Exact uncertain attempt custody, stale actions and later identical input | this run | `viewer/app/typing-transfers.js:94`, `machine/lib/lead-input.js:1845`, `viewer/test/app-terminal-typing-integration.test.js:16` | Check Once Built row 2, held and restart Archive regression, and thread queue projection checks. |
| Safe queue resumption requires positive live composer evidence, including Pi | this run | `machine/service.js:3614`, `connectors/pi/machine.js:167`, `viewer/app/typing.js:90` | Pi empty, typed, multiline, unknown and supported footer fixtures plus held-draft release cases. |
| Provider bookkeeping and direct terminal input stay distinct from tracked submissions | this run | `machine/lib/lead-input.js:584`, `machine/lib/managed-turns.js:98`, `machine/lib/terminal-typing.js:174` | Enrolled common boundary, real Codex first Stop and Kimi wire fixtures, and normal legacy and managed turn tests. |
| Guides, routers and machine/viewer API contracts | this run | `docs/guide/agents-and-models.md:72`, `docs/guide/threads.md:62`, `viewer/app/API.md:58`, `machine/API.md:37` | Guide and index links, checked source ranges, and current API route tests. |

## Deviations from plan

None. The app uses the existing terminal controls and guidance. The approved recovery follow-up owns Take back, held-message retry and new late-evidence matching.

## Routers

The machine router names the manual control module and isolated tmux regression. The viewer router names hub typing and custody. The connector registry and guide document Pi editor evidence and its capture contract.

## Check Once Built

| Row | Observable result | Evidence |
| --- | --- | --- |
| 1 | A manual batch waited for admitted paste/Enter, reached the same fixture pane during the old provider verification hold, and no automated retry, Escape or Ctrl-U interleaved. | Integrated enrolled fixture: write held at +7 ms, provider verification held at +39 ms, manual key to `wc-t-lead` at +40 ms, receipt accepted at +50 ms. Integrated compaction fixture: write lock released and post-write verification held at +32 ms, the manual batch reached `=wc-test:@1.%2` at +33 ms, verification released at +45 ms, and the trace contained no extra mutation through +76 ms. |
| 2 | Manual Ctrl-U cleared the transferred draft. The next identical entry reached the same fixture pane with its own receipt before the old verifier returned. A third entry stayed queued behind it, and the original still had its text and uncertainty afterward. | Real hub and MachineService HTTP fixture: old receipt held at +508 ms, manual clear at +642 ms, successor accepted at +691 ms, and old verifier returned matching evidence at +700 ms. The old entry retained its text and transfer status, with exactly two pastes and two Enter events overall. |

## Fixture latency

The browser and real hub sent input to an isolated HTTP machine double. The fixture held the first key reply for 200 ms while it submitted the remainder of a 20-character burst and Enter. It measured first and final machine arrival separately from visible xterm echo. The delay was artificial and the reported production five-second latency remains unmeasured.

| Browser | Measurement | First machine arrival | Enter arrival | Requests | Visible echo |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium | Approved source | 14 ms | 329 ms | 21 | 1,170 ms |
| Firefox | Approved source | 12 ms | 319 ms | 21 | 1,183 ms |
| Chromium | Sub-lead integrated browser acceptance snapshot | 24 ms | 240 ms | 2 | 402 ms |
| Firefox | Sub-lead integrated browser acceptance snapshot | 25 ms | 267 ms | 2 | 402 ms |

With future background captures held, a single Chromium key arrived in 37 ms and echoed in 115 ms. Firefox recorded 31 ms arrival and 104 ms echo. These observations include the browser and hub scheduler. The browser starts draining after a 10 ms coalescing window. Both after runs verified exact order, and the hub test separately holds an unrelated thread lock while first-key dispatch reaches the machine. It measured 1.58 ms when no admission record was needed and 8.60 ms when the at-risk attempt required a durable admission write.

## Known gaps / residual risks

The production report remains unmeasured. Timing varies with the isolated fixture's browser and scheduler load. Retained input recovery, including Take back, retry of the held input and matching new late evidence, belongs to the approved dependent follow-up.


## Validation evidence

The worker reports in this plan directory carry scoped command output. Integrated evidence:

| Command or isolated check | Result |
| --- | --- |
| `bash machine/test/run.sh machine/test/service.test.js machine/test/lead-terminal.test.js machine/test/lead-input.test.js machine/test/session-compaction.test.js machine/test/pi.test.js` | 378 passed, 0 failures. |
| `npm --prefix viewer test -- test/app-hub.test.js test/app-compaction.test.js` | 235 passed, 0 failures on the accepted hub snapshot. |
| `npm --prefix viewer run test:browser -- test/app-terminal-controls.spec.js test/app-views.spec.js` | 214 passed, 30 skipped, 0 failures on the accepted browser snapshot with the accepted hub implementation. |
| `npm --prefix viewer test -- test/app-terminal-typing-integration.test.js` | 1 passed, 0 failures on the integrated service and hub. |
| `npm --prefix viewer test -- test/app-comparison-fallback.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-verifier-delivery.test.js test/app-uploads-archive.test.js` | 46 passed, 0 failures after the shared tmux fixture began returning physical pane metadata. |
| `bash machine/test/run.sh machine/test/comparison-exact-entrypoint.test.js machine/test/comparison-fallback.test.js machine/test/comparison-launch.test.js machine/test/comparison-runtime.test.js machine/test/comparison-worker-cleanup.test.js machine/test/upload-source-integration.test.js` | 26 passed, 0 failures. |
| Isolated tmux exact-byte test | Literal switches, a literal semicolon and adjacent special keys retained byte and key order on the target pane. |

### Independent verification

Gemini 4 Neon passed round 1 on `73b4877a4409a4f8a69bf2b24724981b1406bbb2` against comparison and picker base `bf1eb3150e30618012ea6a2d364c184764c3229b`. It reran all six commands above, confirmed both Check Once Built rows, and resolved all 1,149 source references across the affected guides. Browser results were 214 passed and 30 skipped. The other commands passed 235 hub, 378 machine, 1 integration, 46 additive viewer, and 26 additive machine tests.

| Browser | First machine arrival | Enter arrival | Requests | Visible echo |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 16 ms | 226 ms | 2 | 392 ms |
| Firefox | 18 ms | 225 ms | 2 | 386 ms |

Its ready single key, with the next poll held, reached the machine at 17 ms and echoed at 82 ms in Chromium. Firefox measured 21 ms and 42 ms. The held hub thread lock fixture measured 0.87 ms with zero admission writes and 2.00 ms with one durable admission write.

### Independent verification after fixture remediation

Gemini 4 Neon passed round 2 on `cd199e670bb9f444691af540fd340d059b48be97`. The comparison commit was `bf1eb3150e30618012ea6a2d364c184764c3229b` and picker base was `73b4877a4409a4f8a69bf2b24724981b1406bbb2`. The repeat passed 214 browser cases (30 skipped), 235 hub, 378 machine, 1 real hub and machine integration, 46 additive viewer and 26 additive machine tests. The supplied retry commands passed 17 Codex and planning cases on clean rerun, all 13 Pi cases, and 99 theme and board cases (one skipped). The unrelated name guard failed identically on the comparison commit. The first Codex retry under concurrent suite load timed out in case 6. It passed the clean rerun in 14.4 seconds.

Both Check Once Built rows passed on this commit. In row 1 the enrolled fixture held the atomic write at +5 ms, began the provider hold at +40 ms and recorded the manual batch in the same fixture pane at +44 ms. The integrated compaction fixture released its write lock and began holding verification at +32 ms, delivered the manual batch at +33 ms and released verification at +44 ms, with no retry or cleanup key. In row 2 the old verifier held at +305 ms, the manual clear reached the exact fixture pane at +347 ms, the later identical entry got its own receipt at +369 ms and the old verifier returned at +379 ms. The original text and uncertain state remained, and the third entry stayed queued.

| Browser | First machine arrival | Enter arrival | Requests | Visible echo |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 16 ms | 224 ms | 2 | 380 ms |
| Firefox | 21 ms | 228 ms | 2 | 389 ms |

For a ready single key with the next poll held, arrival and visible echo were 16 ms and 84 ms in Chromium and 21 ms and 40 ms in Firefox. The hub fixture held the unrelated thread lock and measured 0.61 ms with zero admission writes and 5.19 ms with one durable admission write.

### Full run and later checks

Independent verification passed on `cd199e670bb9f444691af540fd340d059b48be97`. Full-run summary:

```text
commit cd199e670bb9f444691af540fd340d059b48be97
suite viewer-browser exit 1 seconds 1407
suite viewer-node exit 1 seconds 478
suite machine exit 1 seconds 775
suite test-support exit 0 seconds 82
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 87
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

The full machine suite's `tool names do not dispatch outside connectors` failure also occurs at comparison commit `bf1eb3150e30618012ea6a2d364c184764c3229b`. Running `bash machine/test/run.sh machine/test/name-guard.test.js machine/test/pi-turns.test.js` there produced the same deep-equality error at `machine/test/name-guard.test.js:143`, naming the same two pre-existing Gemini comparisons at `viewer/pages/settings.js:2801` and `:2803`. Both source files are unchanged in this build.

The second full run's Codex case 7 (“inferred usage limit holds queue across restart, pre-sweep retry sends Continue once without switch, genuine limit still switches”) failed during viewer startup with `server exited before ready (1): Refused to use a port held by a process it cannot identify.` in `viewer/test/helpers/server.js:80`. The candidate passed the same test with a free port. To compare the actual occupied-port condition, a scratch Node preload gave the fixture one already-bound ephemeral loopback port on the first `freePort()` call for its explicit initial viewer port, delegating subsequent allocations unchanged. The native test, server and assertion output remained unchanged. On both `bf1eb3150e30618012ea6a2d364c184764c3229b` and `cd199e670bb9f444691af540fd340d059b48be97`, that same case and loader exited 1 with the same startup refusal at the same helper. The viewer's explicit-port startup path is unchanged.

The second full run's Firefox case `dense succession children do not overlap or obstruct connectors` failed at `viewer/test/app-views.spec.js:399:20` with `locator.scrollIntoViewIfNeeded: Element is not attached to the DOM` while waiting for the card to stabilize in the connector-crossing loop. The candidate passed this case on a focused rerun. On clean comparison commit `bf1eb3150e30618012ea6a2d364c184764c3229b`, the same unchanged test logic passed 60 unpaced repetitions. With a scratch Playwright config extending the repo config to pace existing browser actions at 105 ms, it failed one of eight Firefox repetitions, with the identical detach error and the same loop and action at comparison line 373. The test body and Agents renderer were unchanged during the comparison.

Focused checks on later commits: None.

## Remediation rounds

Round 1 fixture failures and retry commands are recorded in [REMEDIATION-1.md](REMEDIATION-1.md).

### Remediation 1 integrated results

The Codex, planning and Pi test fixtures now model exact pane targeting. The theme fixture exercises acquisition, release and cursor restoration. Independent reruns passed 17 Codex and planning cases, 13 Pi cases using the supervised runner, and 50 theme cases. The current board browser file passed 49 cases and skipped 1. Its intermittent Firefox failure and the machine name-guard failure both reproduced with the same error on the comparison commit, as recorded in REMEDIATION-1.md.

## Merge with main

GitHub reported conflicts with thread history search from main at `a9281d383c12ca4551baeaab617b7f914c51031a`. The merge at `e4ebf88b89e0902478f8fabdbf5e69e75c33118d` preserved both guide changes and updated shared source references. Independent verification passed on that exact commit. It resolved all 1,272 guide references, confirmed both Check Once Built rows, and passed targeted browser, machine, hub, chat and history search checks. The 20-character burst plus Enter took two requests in each browser. First machine arrival, Enter and visible echo were 18/226/381 ms in Chromium and 17/225/384 ms in Firefox.

Full run summary for the merge:

```text
commit e4ebf88b89e0902478f8fabdbf5e69e75c33118d
suite viewer-browser exit 1 seconds 1473
suite viewer-node exit 1 seconds 496
suite machine exit 1 seconds 768
suite test-support exit 0 seconds 81
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 17
suite install exit 0 seconds 86
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 35
```

Every failure reproduced on the comparison commit `a9281d383c12ca4551baeaab617b7f914c51031a`, with the same test and error:

- Chromium mockup gallery link, `viewer/test/app-mockups.spec.js:2563`. The new picture tab hit the same 30-second URL wait timeout on 4 of 12 comparison repetitions.
- Credential routing through lead succession, `viewer/test/app-lead-succession-routing.test.js:216`. The same test reported “no active receipt for wc-t1-lead” on the first targeted comparison run.
- Connector name guard, `machine/test/name-guard.test.js:143`. The comparison failed on the same two Gemini settings lines with the same deep-equality error.
- Permission prompt clearance, `machine/test/service.test.js:1158`. The same test's clear count was 0 instead of 1 on 2 of 60 parallel comparison repetitions. The assertion is at line 859 on the comparison commit.

The merge was the commit tested. The subsequent completion report update selected no additional focused checks in the full-run reuse query.

## Queued status and Take back correction

The first in-app walkthrough found that a message refused before any terminal write appeared as “may already be sent” and lacked Take back. The fix keeps the private delivery reservation and suppresses its public uncertainty marker when the service confirmed no write. The ordinary message remains eligible for Take back, and genuinely uncertain entries keep their protections.

Independent verification passed on `8d31b35d7791fa2a5a7c10bc40d229f270fa95d0`. It checked both browser engines, the real hub/machine integration, and the focused test picker commands. The browser suite passed all 50 checks and the focused viewer Node run passed all 1,430. The focused machine run reproduced the existing name guard failure on the comparison commit.

Full run summary for the correction:

```text
commit 8d31b35d7791fa2a5a7c10bc40d229f270fa95d0
suite viewer-browser exit 1 seconds 1487
suite viewer-node exit 0 seconds 468
suite machine exit 1 seconds 838
suite test-support exit 0 seconds 84
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 86
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 33
```

The three failures matched comparison commit `a9281d383c12ca4551baeaab617b7f914c51031a`. Chromium's mockup gallery link hit the same 30-second `page.waitForURL` timeout at `viewer/test/app-mockups.spec.js:2563` on 4 of 12 comparison repetitions. The Chromium background save test reported the same expected true, received false assertion for background image identity at `viewer/test/background-network.spec.js:233` on 4 of 30 comparison repetitions. The connector name guard failed on the same two Gemini settings lines at `machine/test/name-guard.test.js:143`.

The subsequent completion report update selected no additional focused checks in the full-run reuse query.

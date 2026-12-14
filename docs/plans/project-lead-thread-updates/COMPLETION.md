---
slug: project-lead-thread-updates
date: 2026-12-13
implemented-by: Gemini 4 Hydrogen workers and Codex sub-lead integration
verified-by:
  - round: 1
    lane: GPT-6.2 Sol
    checks: Gemini implementation and GPT integration
  - round: 1
    lane: Gemini 4 Neon
    checks: Gemini implementation and GPT integration
  - round: 2
    lane: GPT-6.2 Sol
    checks: Gemini implementation, GPT integration and round 1 fixes
  - round: 2
    lane: Gemini 4 Neon
    checks: Gemini implementation, GPT integration and round 1 fixes
  - round: 3
    lane: GPT-6.2 Sol
    checks: Gemini implementation, GPT integration and round 2 fixes
  - round: 3
    lane: Gemini 4 Neon
    checks: Gemini implementation, GPT integration and round 2 fixes
  - round: 4
    lane: GPT-6.2 Sol
    checks: First-scan discard, initial hub reply, receipt binding and visual comparison
  - round: 4
    lane: Gemini 4 Neon
    checks: First-scan discard, exact machine proof, queue and authority
  - round: 5
    lane: GPT-6.2 Sol
    checks: Exact discard and saved-input behavior, guide citations and visual comparisons
  - round: 5
    lane: Gemini 4 Neon
    checks: Exact discard and saved-input behavior, guide citations and visual comparisons
  - round: 6
    lane: GPT-6.2 Sol
    checks: Guide citations, exact Spec commands, Check Once Built and visual comparisons
  - round: 6
    lane: Gemini 4 Neon
    checks: Guide citations, exact Spec commands, Check Once Built and visual comparisons
  - round: 7
    lane: GPT-6.2 Sol
    checks: Passed exact Spec commands and Check Once Built, exact citation and visual audit
  - round: 7
    lane: Gemini 4 Neon
    checks: Passed exact Spec commands and Check Once Built, exact citation and visual audit
  - round: 8
    lane: GPT-6.2 Sol
    checks: Exact full-run retry, indexed source reads, Check Once Built and visual comparisons
  - round: 8
    lane: Gemini 4 Neon
    checks: Exact full-run retry, indexed source reads, Check Once Built and visual comparisons
  - round: 9
    lane: GPT-6.2 Sol
    checks: Passed exact Spec, archive retry, paused membership and approved visual states
  - round: 9
    lane: Gemini 4 Neon
    checks: Passed exact Spec, archive retry, paused membership and approved visual states
---

# Completion Report — Follow thread updates as they happen

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Follow and unfollow threads in the lead's own project | this run | viewer/app/project-follow.js:401, :653, :798 | Follow storage and action tests |
| Deliver decisions, blockers and completions and retain pending updates over restarts | this run | viewer/app/project-follow.js:185, :245, :1326, :1489 | Follow and delivery tests |
| Show followed threads and provide a recap while keeping chat quiet | this run | viewer/pages/assistant-popup.js:228, viewer/pages/thread.js:1194, viewer/app/project-follow.js:913, connectors/hub-common.js:265 | Following browser and private delivery tests |
| Document the feature and update the guide index | this run | docs/guide/assistant-and-project-lead.md:79, docs/guide/README.md:89 | Guide source review and protocol checks |
| Add chat-authorized commands, idempotent membership replies and replay binding | this run | viewer/app/project-follow.js:604, :620, :653, :798, viewer/app/project-lead-actions.js:161 | Replay, generation and action authority tests |
| Resolve canonical project identities and exclude ineligible threads | this run | viewer/app/project-follow.js:384, :401, :1138, :1326 | Project-group, assistant-off and scope fixtures |
| Use one committed source snapshot for the baseline and a fresh generation on re-follow | this run | viewer/app/project-follow.js:435, :653 | Open baseline, interleaved source writes and earlier completion tests |
| Retire or pause subscriptions and reconcile outstanding attempts from the old generation | this run | viewer/app/project-follow.js:531, :798, :1326, viewer/app/project-follow-delivery.js:695 | Unfollow, handoff, deletion and rescope fixtures |
| Capture actionable decisions, blocker episodes and completion milestones | this run | viewer/app/project-follow.js:79, :185, :227, :245 | Source transition and imported history fixtures |
| Give facts durable identities and sequence, with recurring episode handling | this run | viewer/app/project-follow.js:107, :158, :245 | Overlapping blockers, reopen, ordering and assistant-off tests |
| Use fixed labels and mark decisions and blockers that cleared in the meantime | this run | viewer/app/project-follow.js:69, :573, :1118, viewer/app/project-follow-delivery.js:128 | Label, pending fact and open-state fixtures |
| Write journal with both hub writes, reconcile after commit and compact with durable cursor proof | this run | viewer/app/state.js:501, :539, viewer/app/project-follow.js:1436, :1481, :1548, viewer/app/thread-work.js:77 | Stale write, startup, compaction and integrated scheduling tests |
| Atomically intake facts and cursor and deduplicate on recovery | this run | viewer/app/project-follow.js:1118, :1326 | Reconciliation and pending order fixtures |
| Reserve behind queued user work, enforce idle holds, match positive evidence and reconcile lost replies | this run | viewer/app/sessions.js:2149, :2383, viewer/app/project-follow-delivery.js:446, :483, :588, :695 | Exact receipt, durable queue and machine integration tests |
| Wake a live idle lead, bound automatic recovery on unexpected exit, and preserve original user entries and decisions | this run | viewer/app/project-follow-delivery.js:872, viewer/app/project-follow-recovery.js:1028, viewer/app/threads.js:530 | C1, ordinary and waiting-slot handoff checks |
| Keep informational provenance private, fence authority and pause incompatible sessions | this run | viewer/app/project-follow-delivery.js:214, :395, :436, viewer/app/follow-through-publication.js:13, connectors/hub-common.js:39, machine/lib/lead-input.js:122 | Private reply, publication digest, incompatible machine and authority tests |
| Hold Send now and resume ordinary user input only after the private turn settles | this run | viewer/app/project-follow-delivery.js:341, :345, viewer/app/sessions.js:3622, :3686 | Browser Send now and turn attribution fixtures |
| Bind enrolled and legacy submits and persist positive consumption evidence | this run | machine/lib/lead-input.js:671, machine/service.js:353, machine/service.js:3995, :4074 | Enrolled and legacy exact receipt, Pi transcript, replay and restart tests |
| Offer explicit Resume chat on both surfaces, durably own stop and exact replacement, and keep queued chat and card answers in order | this run | viewer/pages/assistant-popup.js:159, viewer/pages/thread.js:6422, machine/service.js:4941, viewer/app/project-follow-recovery.js:257, :479, :618, viewer/app/routes.js:1520 | C2, C3, stop-admission race and saved-input tests |
| Return scoped recent activity with at least 50 settled facts plus all pending facts | this run | viewer/app/project-follow.js:546, :573, :913 | Recap, reload, pending history and source compaction tests |
| Apply the approved layout and accessible overlays to populated, empty and failed loads | this run | viewer/pages/assistant-popup.js:228, :252, viewer/pages/thread.js:1194, :1210 | Approved 390 × 844 phone popup and empty list and 1280 × 800 desktop list comparisons, plus keyboard and link tests |
| Run the focused verification and update project-lead role and card marker guidance | this run | protocol/app/project-lead.md:88, protocol/app/cards.md:263, evidence below | Exact viewer, machine and browser commands and all three Check Once Built items |

## Deviations from plan

The screens retain the current project title, avatar and desktop navigation. The followed list has a Refresh button, and opening it reloads the current list. The dedicated machine stop route persists exact admission before stopping a pane. Retry uses that same operation. The machine accepts pre-stop delivery evidence and retains ownership after admission.

## Routers

Updated `viewer/AGENTS.md` to identify the source journal and intake, private delivery, and recovery modules. The router names where to find each new implementation responsibility.

## Validation evidence

Focused code commit `2ea2140bc49d07941dd6b2f31eb992ff2146e4c6`.

```text
$ npm --prefix viewer test -- test/project-lead.test.js test/assistant.test.js test/protocol-rules.test.js test/app-message-start-core.test.js test/app-message-start.test.js test/app-idle-backstop.test.js test/app-durable-delivery-admission.test.js
# tests 288
# pass 288
# fail 0
# cancelled 0
# skipped 0
```

```text
$ bash machine/test/run.sh machine/test/project-lead.test.js machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js machine/test/connectors-contract.test.js
# tests 91
# pass 90
# fail 1
# cancelled 0
# skipped 0
```

```text
$ npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js test/app-project-lead.spec.js test/app-message-start.spec.js test/app-send-now.spec.js
126 passed (6.2m)
```

```text
$ npm --prefix viewer test -- test/app-project-follow.test.js test/app-project-follow-delivery.test.js test/app-project-follow-recovery.test.js
# tests 35
# pass 35
# fail 0
# cancelled 0
# skipped 0
```

The focused machine run has the same single failure reproduced on the comparison commit in `machine/test/name-guard.test.js`.

The first focused viewer run reported a single failure in `concurrent first sends start only one lead and preserve order` (expected one start, observed zero). The isolated case and the repeat of the exact focused command passed. The isolated test also passed on the comparison commit.

### Check Once Built

| ID | Result | Evidence |
|----|--------|----------|
| C1 | Passed | User message during bounded unexpected-exit recovery, original decision still answerable and no divider or unread count. |
| C2 | Passed | Full conversation and popup with zero queued inputs. Resume chat is available and the ordinary Restart action is suppressed while recovery owns the session. |
| C3 | Passed | Start occurs once, its reply is lost, a fresh hub adopts the exact replacement and transfers saved chat and decision answers in original order. |

All three approved browser comparisons were enrolled under `follow-updates-T4-2-accepted` (cohort `911ba565-85d0-4398-ab69-060ca09da62f`).

### Full run and later checks

The full repository re-run tested `f6df0971091c9d2a16669451873973692cb726b2` after both independent verifiers passed. The full runner recorded all nine suites.

```text
commit f6df0971091c9d2a16669451873973692cb726b2
suite viewer-browser exit 0 seconds 1429
suite viewer-node exit 1 seconds 491
suite machine exit 1 seconds 774
suite test-support exit 0 seconds 82
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 20
suite install exit 0 seconds 86
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 33
```

Both full-run failures were reproduced on comparison commit `16bca475165285b189c210b9c828c1637c15b5fe`.

- `machine` failed `tool names do not dispatch outside connectors` in `machine/test/name-guard.test.js:143`. The isolated comparison command `bash machine/test/run.sh machine/test/name-guard.test.js` reported the same deep-equality assertion and both Gemini name checks in `viewer/pages/settings.js:2801` and `:2803`.
- `viewer-node` failed `§3.7 Round 14 + HTTP handoff` in `viewer/test/app-private-secret-card.test.js:629`. The unmodified comparison checkout reproduced the same `500 !== 200` assertion at the export check on line 727 using `WHEELCHAIR_FULL_RUN=1 node --test viewer/test/app-private-secret-card.test.js`. A diagnostic rerun that logged the response after it returned reproduced `Could not build the handoff file: invalid thread` on both commits.

## Known gaps / residual risks

The machine Spec command exposes the existing `tool names do not dispatch outside connectors` failure at the Gemini comparisons in `viewer/pages/settings.js:2801` and `:2803`. The same test and error reproduce at comparison commit `16bca475165285b189c210b9c828c1637c15b5fe`.

## Remediation rounds

### Round 1

The two verifiers checked `2e6605f5d78351e6c09a798793032330024ffe29`. The GPT verifier reported five gaps and the Gemini verifier reported PASS. Both independently completed the Spec commands. The machine name-guard failure reproduced on the comparison commit in both checks. The round was sealed under `follow-updates-verification-1-checkpoint`.

| Finding | Correction | Re-check |
|---------|------------|----------|
| Settings Off could retire a subscription | Preserve generation and intake through runtime holds and wake delivery after eligibility returns | 94 focused storage and protocol checks passed |
| Unfollow could re-enter an enrolled buffered update | Fence all retired attempts, finalize only against exact proof and preserve paused generations for later delivery | 15 delivery checks passed |
| Claude queue custody could settle a private update | Require exact consumed transcript input and apply the same rule at the machine recovery stop | Exact machine command had 90 passes and the matching baseline failure. The targeted enrolled fixture passed. |
| Stopped replacement replay could take the saved queue | Keep the operation and inputs in place and require exact pane absence before fresh explicit retry | Combined follow suite passed 42 checks, including C1, C3 and stopped, ended and failed replay cases. |
| Mobile empty-list header was too tall | Align the top edge, divider and copy at 390 × 844 with both controls present | 90 popup browser checks passed. The corrected comparison is enrolled under `follow-updates-r1-t10-accepted`. |

The exact viewer command passed all 288 checks again. The integrated zero-input Resume chat check passed all three Chromium and Firefox cases.

### Round 2

The re-check covered `f6d41b1f83e67eb146ec8c18c54d43aece2e78f6`. Both verifiers passed C1, C2 and C3. The GPT verifier reproduced four further gaps and the Gemini verifier reported PASS. The paired report checkpoint is `follow-updates-verification-2-checkpoint`.

| Finding | Correction | Re-check |
|---------|------------|----------|
| Later ordinary input could stall behind a known enrolled buffer | Allow an exact pre-existing buffer at the queue head to finish its reservation, then deliver the newer input with ordinary authority | 45 delivery and durable-admission checks passed |
| A confirmed Claude discard left the receipt queued | Settle the exact discarded queue record as permanently unsent, allowing the shared recovery proof to resolve the hold | Exact machine command had 91 passes and the same baseline failure |
| Targeted recaps exposed inactive or ineligible source history | Apply the same source eligibility and current-generation filter to targeted and unfiltered recaps | 95 follow and protocol checks passed |
| The desktop list header and rows sat too low | Align the overlay top, header and first row to the approved 1280 × 800 screen, with the actual project and Refresh control present | 22 full-conversation browser checks passed. The coordinator captured both renders and measured a 45 px built header and a 45.3 px approved header. The worker checkpoint marked its submitted media unavailable, so the re-check will capture the corrected desktop comparison again. |

The exact viewer command passed 288 checks. The combined follow tests passed 44 checks, including C1 and C3. The integrated C2 browser check passed all three cases.

### Round 3

Both verifiers checked `3720d4131a5c7bb9c304a8fc70e7e4ae804620fb`. C1, C2 and C3 passed. Both approved phone states and the corrected desktop list were captured and published in cohort `fffde8c9-b261-4dfc-b144-d3785e35b417` under `follow-updates-verification-3-checkpoint`. The GPT verifier found that the exact discard proof required a prior queue observation. The Gemini verifier reported PASS.

T15 handles uniquely linked queue-and-discard evidence on the first observation and saves its transcript range as permanent unsent evidence. The machine accepts the exact Claude file the connector discovers for the same session and account. Resume chat returns a settled no-effect receipt before stop admission. The positive and malformed-proof fixtures passed. Separate authenticated probes passed with both an existing and a newly discovered transcript and confirmed the old lead remained live.

The integrated follow suite passed 44 checks. The zero-input Resume chat browser check passed three cases. The machine Spec command passed 92 checks and reproduced the comparison commit name-guard failure.


### Round 4

Both verifiers checked `d1a2718a2dae580079278d91636b9ce319b49963`. The Gemini verifier reported PASS. The GPT verifier confirmed valid first-scan proof across all timings and reported three further findings. Both independently checked C1, C2 and C3 and ran the three exact Spec commands. The GPT verifier recaptured both phone states and the full desktop conversation. The captures are published under `follow-updates-verification-4-checkpoint`, cohort `84905308-1f55-4f8c-872e-0cea6352e7ed`. The required browser command passed all 126 checks. The intermittent picker Archive case passed on isolated and full-file reruns on each commit.

| Finding | Correction | Re-check |
|---------|------------|----------|
| Exact permanent unsent POST reply stranded ordinary chat | Clear the matched private queue head, return its fact to backoff, and wake queued ordinary input with its original authority. A pre-existing saved refusal only clears after exact machine evidence. | A restarted hub delivered ordinary chat over the authenticated machine path and emptied the queue. The 47 delivery and admission checks passed on rerun. One fixture's scheduled reconciliation settled before the initial run made its explicit lookup. |
| Rejected discard evidence fell through to a retryable draft | Retain uncertainty when initial submit does not have exact discard proof. Preserve the ordinary receipt fallback. | A malformed initial reply and its lookup remained uncertain until exact proof arrived. Valid positive and ordinary cases passed. |
| Another Claude session's discard could settle the receipt | Apply the connector's main-session filter to private discard rows for first-scan and saved-queue evidence. | All 15 connector tests passed and the authenticated wrong-session receipt remained uncertain. |

On the integrated build, all 46 follow checks passed, including C1 and C3. C2 passed in all three Chromium and Firefox cases. All nine authenticated machine probe scenarios passed. The exact machine command passed 93 tests with only the reproduced name-guard failure.


### Round 5

Both verifiers checked `2442c302f71808d1a626d73daee8651296d1f22c`. The viewer Spec passed 288 checks, the browser Spec passed 126, and the machine Spec passed 93 with the reproduced name-guard failure. The integrated viewer rerun also passed all 288. Both verifiers confirmed the Round 4 fixes with authenticated probes, verified C1, C2 and C3, and recaptured all three approved states. The visual evidence is published under `follow-updates-verification-5-checkpoint`, cohort `3c262fca-33a5-4186-ab2b-f0d4ff78872a`.

The GPT verifier found shifted source citations in the guide. T19 corrected the recovery references and audited the guide across the original sources and the integrated build. All 1,298 source citations and 209 local links passed the integrated path, range and anchor check. The changes update citations only. The prior runtime and visual evidence still covers the same executable files and approved artifacts.


### Round 6

Both verifiers checked `e5177ce6a10bdc19788c65acec99d3278bd160f6`. They passed C1, C2 and C3, all 288 viewer and 126 browser Spec checks, and all machine Spec checks other than the confirmed name-guard failure. Both verifiers independently matched the approved layouts. The checkpoint is `follow-updates-verification-6-checkpoint`, cohort `b0cd1bd6-359c-4cb8-9473-9cb27c1c2398`.

They agreed that two source citations still pointed to adjacent machine code. T20 cites the project path scan and Git check at `machine/service.js:6861-6877`, the GitHub origin lookup at `machine/lib/projects.js:414-415`, and claim commit creation and push at `machine/service.js:7020-7039`. The integrated check read the cited text and confirmed the relevant calls in each range. All 1,298 source references and 209 local guide links passed the path, line-range and anchor check.


### Round 7 and first full run

Both independent verifiers passed `eb262dea5766c8257467513aefe05d849be2189c`. C1, C2 and C3 passed. They verified the exact project and handoff citations and enrolled both sets of approved visual comparisons under `follow-updates-verification-7-checkpoint`, cohort `0139f998-1d9e-4e23-a3bc-7e36f7347f39`. The viewer Spec passed 288 checks and the browser Spec passed 126. The machine Spec passed 93 checks and reproduced the comparison commit name-guard failure. The GPT verifier separately passed 19 authenticated boundary probes. Its exact viewer and browser reruns recorded successful exits after the first viewer run timed out during a large project read and the first browser wrapper lost its exit status.

The repository full run on that commit reported the following results.

```text
commit eb262dea5766c8257467513aefe05d849be2189c
suite viewer-browser exit 0 seconds 1534
suite viewer-node exit 1 seconds 520
suite machine exit 1 seconds 809
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 90
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

The full browser suite had 3,401 passes and 57 skips. The machine name-guard failure matched the comparison commit. The viewer Node suite passed 3,100 checks and failed 15 assertions, including nested cases, across `app-hub.test.js`, `app-polling-index.test.js` and `app-scan-hot-paths.test.js`. Both isolated archive-read failures and all 50 polling and hot-path checks pass on the comparison commit. Background follow reconciliation was scanning unrelated archived thread bodies. The case list, retry command and correction task are recorded in `REMEDIATION-7.md`.


T21 uses the thread work index for eligible follow destinations. Background work opens only those destinations and exact attached source snapshots. Startup reconciles persisted state after seeding the index, and source compaction still requires durable cursor proof. The integrated retry command and the three follow files passed all 321 checks, including C1 and C3. C2 passed all three Chromium and Firefox cases. The authenticated restarted-hub queue probe passed, and all 1,298 guide source citations and 209 local links passed their check.


### Round 8

Both verifiers checked `f14eeb5560cab15d3b9216b4d1d2ed46a80643b3`. The three full-run retry files passed all 275 checks independently in each lane, including all 15 previous failures. The GPT verifier checked exact source, settings and cursor-gated compaction reads and preserved 101 pending facts without opening unrelated archive bodies. Both verifiers passed C1, C2 and C3 and the 126 browser checks, and published both sets of approved visual comparisons in cohort `08faf140-329b-492e-bb7a-671b3baee3cc`. The existing name guard matched on the comparison commit. The GPT verifier reproduced an intermittent large project-read timeout on the same comparison test and route. Timing and port errors in picker runs cleared on isolated reruns. The Gemini viewer Spec passed all 288.

The GPT verifier found that repeating Follow immediately after a reconnect or a handoff abort could replace a still-paused membership and strand its pending facts. T22 treats paused membership as current for a repeated Follow and exact operation replay. Both integrated authenticated probes passed. The two regression cases verify that reconciliation resumes the same generation and makes the saved fact eligible for delivery. All 48 integrated follow and recovery checks passed, including C1 and C3, and all three C2 browser cases passed.


### Round 9

Both verifiers passed `f6df0971091c9d2a16669451873973692cb726b2`. They checked that repeat Follow and exact operation replay preserve the current generation, pending updates become eligible after reconnect or handoff abort, and old operation identities cannot change a later generation. The exact archive retry passed all 275 checks. The three Check Once Built scenarios passed again, and the paired phone and desktop evidence was enrolled under `follow-updates-verification-9-checkpoint`, cohort `5fbf4054-04c8-4ee9-8779-5b3fc564948d`. The Accepted Risks table remains empty.

## Pull request readiness

Merging main at `e5855382edd09d805281337e7cccb3c4c2860c80` brought in project-lead memory and the Enter delivery repair. The merge keeps follow updates read-only across both action paths and preserves the exact reservation while it waits for project admission. Independent verification passed the merged runtime, the three recovery scenarios, and the three approved visual comparisons. The first full run exposed a queue test that assumed its explicit reconciliation would run first, and a gallery navigation timeout. The retry changed only the queue test to check durable settlement of the exact update. Independent verification passed the retry and the gallery scenario.

The second full run tested the exact retry commit.

```text
commit 5bd05edd912bf273a4e09efc1411b2476fda78fc
suite viewer-browser exit 0 seconds 1440
suite viewer-node exit 0 seconds 495
suite machine exit 1 seconds 767
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 86
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 33
```

Viewer Node passed all 3,145 tests. The browser suite passed 3,435 tests and skipped 57. The machine suite's only failure was `tool names do not dispatch outside connectors` in `machine/test/name-guard.test.js:143`. It reported the same two provider-name comparisons in `viewer/pages/settings.js:2801` and `:2803` on the tested commit and comparison commit. The verifier confirmed the match. This report update contains documentation only.

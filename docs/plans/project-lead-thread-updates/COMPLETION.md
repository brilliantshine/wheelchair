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
| Retire or pause subscriptions and reconcile outstanding attempts from the old generation | this run | viewer/app/project-follow.js:531, :798, :1326, viewer/app/project-follow-delivery.js:687 | Unfollow, handoff, deletion and rescope fixtures |
| Capture actionable decisions, blocker episodes and completion milestones | this run | viewer/app/project-follow.js:79, :185, :227, :245 | Source transition and imported history fixtures |
| Give facts durable identities and sequence, with recurring episode handling | this run | viewer/app/project-follow.js:107, :158, :245 | Overlapping blockers, reopen, ordering and assistant-off tests |
| Use fixed labels and mark decisions and blockers that cleared in the meantime | this run | viewer/app/project-follow.js:69, :573, :1118, viewer/app/project-follow-delivery.js:128 | Label, pending fact and open-state fixtures |
| Write journal with both hub writes, reconcile after commit and compact with durable cursor proof | this run | viewer/app/state.js:501, :539, viewer/app/project-follow.js:1444, :1489, :1548 | Stale write, startup, compaction and integrated scheduling tests |
| Atomically intake facts and cursor and deduplicate on recovery | this run | viewer/app/project-follow.js:1118, :1326 | Reconciliation and pending order fixtures |
| Reserve behind queued user work, enforce idle holds, match positive evidence and reconcile lost replies | this run | viewer/app/sessions.js:2149, :2383, viewer/app/project-follow-delivery.js:438, :475, :677 | Exact receipt, durable queue and machine integration tests |
| Wake a live idle lead, bound automatic recovery on unexpected exit, and preserve original user entries and decisions | this run | viewer/app/project-follow-delivery.js:854, viewer/app/project-follow-recovery.js:1028, viewer/app/threads.js:530 | C1, ordinary and waiting-slot handoff checks |
| Keep informational provenance private, fence authority and pause incompatible sessions | this run | viewer/app/project-follow-delivery.js:214, :394, :428, viewer/app/follow-through-publication.js:13, connectors/hub-common.js:39, machine/lib/lead-input.js:122 | Private reply, publication digest, incompatible machine and authority tests |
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

Independent verification and the full run are pending.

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

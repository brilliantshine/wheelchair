---
slug: linear-reassignment-handoff
date: 2027-01-01
implemented-by: "GPT top-tier workers, with sub-lead integration"
verified-by:
  - round: 1
    lane: Claude Opus
    checks: GPT top-tier workers and sub-lead integration
  - round: 2
    lane: Claude Opus
    checks: GPT remediation workers and sub-lead integration
  - round: 3
    lane: Claude Opus
    checks: GPT loader remediation and its sub-lead integration
  - round: 4
    lane: Claude Opus
    checks: GPT visual remediation and sub-lead integration
---

# Completion Report — Hand off a thread when its Linear issue is reassigned

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
| --- | --- | --- | --- |
| Offer only for a confirmed assignment from the linked work to a teammate. Preserve one offer across feed and write settlement. | This run | `viewer/app/linear-board/sync.js:22-44`, `viewer/app/linear-handoff-context.js:53-74` | Board sync and feed-first transfer fixtures |
| Pending and busy offer, existing export gates, dismissal, reopening, and take-back assignment | This run, using the pre-existing export and assignment gates | `viewer/app/handoff.js:376-407`, `viewer/app/linear-handoffs.js:212-294`, `viewer/pages/thread/linear-handoff.js:145-160` | Sender handoff browser and Node fixtures |
| Separate exact-file review and affirmative approval, including workspace file visibility and fresh review after changes | This run, using the pre-existing export content filters | `viewer/app/linear-handoffs.js:153-184`, `viewer/pages/thread/linear-handoff.js:303-345` | Exact preview and stale approval tests, sender review comparison |
| Bound and isolated v7 staging, exact bytes, legacy/manual compatibility, and retry through the native push and source freeze | This run, using pre-existing Git ownership, eligibility and older file readers | `viewer/app/handoff.js:464-490`, `viewer/app/linear-handoff-publication.js:59-97` | Handoff export, import, restart and machine Git fixtures |
| Project-workspace upload and bounded authenticated download, private signed URL recovery, durable attachment writes and actual returned attachment identity | This run, using the pre-existing Linear connection and queue | `viewer/app/linear/files.js:1`, `viewer/app/linear/file-handle.js:1`, `viewer/app/linear/attachments.js:1`, `viewer/app/linear/upload-plans.js:1`, `viewer/app/linear-handoff-publication.js:23-55` | Linear client, privacy, writes and workspaces fixtures |
| Fresh, bounded discovery, opaque pickup ID, access check and blocker, pickup in one action, recovery, and return on the original linked row | This run | `viewer/app/linear-handoff-recipient.js:124-164`, `viewer/app/linear-handoff-recipient.js:270-316`, `viewer/pages/board-linear.js:256-319` | Board route, file proof, native import and recipient browser fixtures |
| Manually downloaded v7 follows the same proof path and can be retried after connecting the matching project workspace | This run | `viewer/app/linear-handoff-recipient.js:325-344`, `viewer/app/handoff-import.js:61-69`, `viewer/pages/new.js:769-803` | Manual v7 import with and without follow scope, retained-file browser test, legacy native handoff tests |
| Git claim arbitration and one active issue link with competing joins, cancellation, Archive and landed-claim restart | This run, using the pre-existing native claim flow | `viewer/app/linear-board/actions.js:76-135`, `viewer/app/handoff-ops.js:221-243` | Import, handoff operation, restart and board take-on tests |
| Applied-import receipt on the same attachment. Sender requires exact file and independent native claim proof. | This run | `viewer/app/linear-handoff-receipts.js:59-112`, `viewer/app/linear-handoff-receipts.js:115-165`, `viewer/app/handoff-ops.js:221-243` | Native receipt-before-resume, lost-reply restart and exact Git claim evidence tests |
| Reassignment and Undo invalidate the old pickup, reconcile pending writes, and preserve recoverability and fresh review | This run, using pre-existing native Undo | `viewer/app/linear-handoffs.js:65-72`, `viewer/app/linear-handoffs.js:297-333`, `viewer/app/linear-handoff-publication.js:100-149` | Take-back, stale export, switch/reconnect, already-removed attachment and Git ownership tests |
| Shared workspace issue/comment feed and linked-issue lookup contracts | Pre-existing | `viewer/app/linear/changes.js:1`, `viewer/app/linear-board/index.js:1` | Linear board, writes and automatic updates regression suites |
| Seven approved comparisons, including revised busy phone and desktop return | This run | `viewer/pages/thread/linear-handoff.js:1`, `viewer/pages/board-linear.js:256-319` | Four sender captures and three recipient captures published in the accepted worker checkpoints |
| Matching user guide and index with checked source ranges | This run | `docs/guide/linear.md:85`, `docs/guide/handoffs.md:24`, `docs/guide/README.md:1` | 31 index and cross-guide anchors, final guide source-range validation |

## Deviations from plan

The exact-file digest is in attachment metadata and in the native Git pickup trailer. The v7 file contains the export ID, workspace, issue and intended assignee. The trailer carries only the SHA-256 of those exact bytes. Git separately verifies the claim is on the remote branch, its sole parent is the export head, and its tree is unchanged. The approved machine boundary is additive.

The integrated local test suite also includes `test/linear-handoffs.test.js` and the browser suite for New thread import. No authorized Linear test workspace was available for the live check.

## Routers

Updated `viewer/AGENTS.md` with the sender, recipient, receipt, Linear file and browser module owners. Updated `machine/AGENTS.md` with the read-only native handoff export and claim evidence.

## Validation evidence

### Check Once Built

| # | Result | Evidence |
| --- | --- | --- |
| 1 | **Unverified against live Linear.** No authorized synthetic test workspace with the existing read/write OAuth connection was available. | The local fixture checks synthetic upload, byte-identical authenticated download, application and pickup status. No live issue or real chat content was used. |
| 2 | **Passed with the local fixture.** | `viewer/test/linear-handoffs.test.js:353` holds the board assignment response while the actual issue feed saves the confirmed transition. The sender generates one offer and keeps the same exact-file review after the acknowledgement. |
| 3 | **Passed with the local fixture.** | `viewer/test/app-handoff-restart.test.js:338` holds a competing link until cancellation settles. The active and Archive restart cases beginning at line 380 recover the exact landed claim and restore its issue link. The native integration at `viewer/test/linear-handoffs.test.js:765` verifies the issue link and durable receipt before the lead resumes once and confirms one update to the original attachment. |

### Focused commands

```bash
node test-support/code-checks.js
npm --prefix viewer test -- test/app-handoff-linear.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-handoff-restart.test.js test/linear-handoffs.test.js test/linear-board-sync.test.js test/linear-board-changes.test.js test/linear-board-take-on.test.js test/linear-updates.test.js test/linear-client.test.js test/linear-writes.test.js test/linear-workspaces.test.js test/linear-privacy.test.js
bash machine/test/run.sh --test-name-pattern=handoff machine/test/service-confirmed-archive.test.js machine/test/service.test.js
npm --prefix viewer run test:browser -- test/app-handoff.spec.js test/app-board-linear.spec.js test/app-new-thread-linear.spec.js
```

Integrated Node run at `dc0dce4ba`:

```text
# tests 569
# suites 0
# pass 569
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

Code checks reported `code checks: passed` and `warning: skipped pyflakes: pyflakes is not installed`. The machine lane passed 17 focused tests. The integrated Chromium run reported `96 passed (2.0m)`.

The final guide check passed 31 index and cross-guide anchors and 124 source ranges on 17 revised source lines. The accepted documentation lane checked 563 source ranges before final integration.

### Full run and later checks

The first full run on `4fbd37e49108129214be8ad37de414025979bea2` finished with nonzero viewer browser, viewer Node and machine exits. Its unedited summary and comparisons are in `REMEDIATION-2.md`.

The rerun used the repository runner with `WHEELCHAIR_NODE_CONCURRENCY=3` and `WHEELCHAIR_BROWSER_WORKERS=4`. All ten suites exited 0 on the exact independently verified commit.

```text
commit b0760fdd1f51653482a7478efbdc596ada337437
suite viewer-browser exit 0 seconds 1298
suite viewer-node exit 0 seconds 711
suite machine exit 0 seconds 537
suite test-support exit 0 seconds 94
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 1
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 34
```

Later focused checks: none.

## Known gaps / residual risks

Live Linear compatibility remains unverified as recorded in Check Once Built row 1. Linear assignment and attachment writes use separate remote operations. The implementation rechecks current scope and assignment and reconciles uncertainty before permitting pickup or removal. Attachment removal cannot recall downloaded copies. Unsupported Git evidence keeps pickup or removal pending. After more than four historical transfers and a switch to a hub without the associated recipient records, discovery may fail closed at its attachment candidate limit. The existing hub's trusted local receipts exclude its proven settled history.

## Remediation rounds

### Remediation 1

Pass 1 pinned `23b5a80d2fb97eae3114b2a5742bf43b922ddb45`. The independent verifier passed all 569 focused Node, 96 Chromium and 17 machine tests, and code checks passed with pyflakes unavailable. Check Once Built rows 2 and 3 passed against the local fixture. Live row 1 remains unverified.

The verifier returned FAIL after reproducing the recipient board's lingering recovery state and intermittent pickup action. Four approved screens lacked details in the implementation, and old attachments could exhaust the candidate limit. The seven comparisons were checkpointed together. See `REMEDIATION-1.md` for the correction tasks. The full repository suite is pending the next independent verification pass.

The fix commits preserve one pickup action throughout a bounded refresh, clear the action after native completion, and recognize a confirmed lead launch in the same import run after an interrupted completion save. They retain exact replay and genuine pending recovery, filter settled local attachment history, and check exact Linear proof before both local claim creation and remote dispatch. The merged browser fixtures include staged mockup and lesson counts, pickup size and local time, blocked Git location and the Linear fallback link, and the original desktop row's status and size. Worker comparisons were enrolled at their exact revisions.

The merged code at `5f978a60d6902b6b9adc0d82e53bb0798d22e23e` passed 588 focused Node tests and code checks. New integration scenarios cover a saved manual return, an offline workspace that can retain its display without accepting a pickup, a different-run lead, and a confirmed same-run lead when the post-start marker save is interrupted. The browser command passed all 97 tests, with 96 in Chromium and one tagged Firefox review test (`97 passed (2.1m)`). Guide checks passed 31 anchors and 92 source ranges on 13 remapped reference lines.

### Remediation 2

Pass 2 independently verified all 588 focused Node tests, 97 browser tests (Chromium and tagged Firefox), 17 handoff machine tests, and the picker’s name-guard test. Code checks passed and skipped pyflakes because it was unavailable. Checks against the real local board route preserved the pickup across 67 polls with 60 assigned issues. All seven comparisons were published for this exact pin. Check Once Built rows 2 and 3 passed against the local fixture. Row 1 remains unverified live.

The subsequent full run exposed a missing script declaration for the new thread Linear handoff module. The same loader check passed at the comparison commit. The separate mockup split timeout reproduced on the base revision with the same test and error. Succession and machine service checks passed when isolated with tracing, so their earlier full-run failures do not count as baseline evidence. The next verification round includes those files, and the next full run will use reduced concurrency.

The exact source fix at `0e0315e2d69032b3bfa75bc9231606a7ee08ca8a` registers the new module once, before its first listed consumer. Independent scout review confirmed the order and left the loader checks intact. The merged revision passed both loader tests and all six focused sender and native recovery browser tests (`8 passed (20.4s)`). The eight shifted guide references were remapped. The focused traced cached-run invocations for both the machine service and succession files passed on the feature.

### Remediation 3

Pass 3 at `b1b774e9aa5975c0ec93f5efccef35870d41dbc5` verified the repaired thread loader and passed all earlier failing commands. The verifier recorded 588 focused Node tests, 97 browser tests, 17 focused machine handoff tests, 195 machine service tests, and the selected name-guard tests. The succession file passed all 47 tests. The mockup split file passed all 35, including the previously timed-out popup. Code checks passed with pyflakes skipped.

The verifier returned FAIL on four additional approved-screen details. `REMEDIATION-3.md` records the corrections. The seven comparisons were checkpointed as one round. The repository full run passed on the verifier's fourth pinned revision.

The accepted revisions implement the stacked blocked-phone controls and standalone fallback, the approved reason and reassurance, the original desktop return identifier, and the sender's Undo sentence. They preserve the existing actions and native ownership behavior. The broader integrated browser run passed 99 cases before one fractional outer-border viewport assertion failed. After the fixture checked the fully visible fallback action, all six targeted integrated checks passed, including Chromium and tagged Firefox at 390 × 844 and the desktop original-thread row at 1280 × 800. Guide validation checked 31 anchors and 123 ranges on eight revised source lines. Review of the combined capture confirmed the banner, controls and fallback fit when the blocked card is scrolled into view.

Independent pass 4 pinned `b0760fdd1f51653482a7478efbdc596ada337437`. Pass 4 independently passed all 588 focused Node tests, 98 browser tests (Chromium and tagged Firefox), 17 handoff machine tests, 195 machine service tests, 47 succession tests, both popup loader tests, the modified/middle comparison picture case, and the two name-guard tests. Code checks passed with pyflakes unavailable. All seven exact approved screen comparisons passed and were published. Check Once Built rows 2 and 3 passed locally. Row 1 remains unverified live. The full rerun passed all ten suites and cleared the previously failing machine service, succession, comparison picture and loader files.

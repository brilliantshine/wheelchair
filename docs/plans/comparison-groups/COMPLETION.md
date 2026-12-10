---
slug: comparison-groups
date: 2026-12-09
implemented-by: "Standard gpt-6.1-terra, Heavy gpt-6.2-sol, Standard gemini-4-hydrogen, Standard claude-sonnet-5-5, and the build sub-lead"
verified-by:
  - round: 1
    lane: gpt-6.2-sol
    checks: GPT and Gemini implementation, FAIL on 36e5c14e725b882a49330bbcadf76c8fb850c69a
  - round: 1
    lane: claude-opus-5-5
    checks: GPT and Gemini implementation, FAIL on 36e5c14e725b882a49330bbcadf76c8fb850c69a
  - round: 2
    lane: gpt-6.2-sol
    checks: GPT remediation and original mixed-provider build, FAIL on 7ea979d810dcf4dbe17c19243eaabe8fa16552cf
  - round: 2
    lane: claude-opus-5-5
    checks: GPT remediation and original mixed-provider build, FAIL on 7ea979d810dcf4dbe17c19243eaabe8fa16552cf
  - round: 3
    lane: gpt-6.2-sol
    checks: GPT remediation and original mixed-provider build, FAIL on 6da52d227ac30bf0c818637c3222f82d4a69833f
  - round: 3
    lane: claude-opus-5-5
    checks: GPT remediation and original mixed-provider build, FAIL on 6da52d227ac30bf0c818637c3222f82d4a69833f
  - round: 4
    lane: gpt-6.2-sol
    checks: original mixed-provider build, raw FAIL with one accepted rare path on 6ffad8161631642e785f71e96d61c8c8e1d6827c
  - round: 4
    lane: claude-opus-5-5
    checks: original mixed-provider build, PASS on 6ffad8161631642e785f71e96d61c8c8e1d6827c
  - round: 5
    lane: claude-opus-5-5
    checks: All five prior Full fixes and scoped verification, PASS on 99d4ec273dec2b6b1c9c7279e4b1529d4d5683af
  - round: 5
    lane: gpt-6.2-sol
    checks: All five prior Full fixes and scoped verification, PASS on 99d4ec273dec2b6b1c9c7279e4b1529d4d5683af
  - round: 6
    lane: claude-opus-5-5
    checks: Phone board fixture and picker, PASS on 757faf60d9c61ebfe8ccab56467c37df755dbf8b
  - round: 6
    lane: gpt-6.2-sol
    checks: Exact approved commands, integration checks and board fixture, PASS on 757faf60d9c61ebfe8ccab56467c37df755dbf8b
---

# Completion Report — Comparison groups

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Build approval, pre-upgrade standalone mode, exact waiting/reconnect/replacement receipts and version gates | This run with existing approval and placement gates | `viewer/app/threads.js:1077`, `viewer/app/planning.js:196`, `viewer/app/sessions.js:624`, `machine/service.js:1681` | Launch, direct and delegated planning, machine guard, and standalone replacement fixtures. |
| Selected comparison pair, compact phone and desktop layout, screen list, navigation and comments | This run with existing picture and comment transport | `viewer/pages/thread.js:3391`, `viewer/pages/thread.css:1143`, `viewer/pages/picture.js:126` | Four approved browser specs in Chromium and Firefox, plus phone and desktop screenshots at the accepted v3 sizes. |
| Accepted worker report and exact planned verifier attempt, including replacement and eligible provider fallback | This run | `machine/lib/comparison-worker-results.js:47`, `viewer/app/comparison-workflow.js:76`, `viewer/app/comparison-rounds.js:73`, `viewer/app/sessions.js:624` | Machine and hub roster, provider report, approved start, and private admission fixtures. |
| Structured and legacy report evidence, ordered row, public summary and status | This run | `machine/lib/comparison-report.js:88`, `machine/lib/comparison-custody.js:166`, `viewer/app/comparison-delivery.js:57` | Legacy and structured intake, GAP deduplication, explicit differences, no-evidence and partial-media fixtures. |
| Authoritative named and exact legacy mockup binds and retry | This run with existing strict HTML reader | `viewer/app/comparison-media.js:71`, `viewer/app/mockup-files.js:85`, `machine/service.js:100` | Authenticated exact reads distinguish missing, unsafe and retryable paths. Browser retry and archive-compatible media. |
| Private source authorization, opened descriptor, stable capture copy, cleanup holds and deferred removal | This run | `machine/lib/upload-source.js:22`, `machine/lib/upload-scope.js:21`, `machine/lib/comparison-custody.js:166`, `machine/lib/comparison-cleanup.js:29`, `machine/service.js:1004`, `machine/service.js:4518` | Upload boundary fixtures, real Git partial removal before bookkeeping, stopped verifier TMPDIR grace, and replacement standalone sharing. |
| Sharing checkpoint, exact proofs, restart and publication | This run | `machine/lib/comparison-runtime.js:14`, `machine/lib/comparison-service.js:70`, `viewer/app/comparison-publication.js:104`, `viewer/app/comparison-delivery.js:57` | Private checkpoint restart, worker receipt replay, delayed selected report, duplicate and changed relays, admission race with Archive. |
| Order, paging, exact targets, public metadata and privacy | This run | `viewer/app/chat-comparisons.js:24`, `viewer/app/chat.js:444`, `viewer/app/chat-cache.js:22`, `viewer/app/compact.js:173`, `viewer/app/polling.js:11`, `viewer/app/routes.js:1178` | Approved chat gates, browser fixtures for stable history and off-page selection, hidden result and image metadata assertions. |
| Existing archive keep and Advance title-only compatibility | Pre-existing behavior exercised with new comparison cards | `viewer/app/threads.js:600`, `viewer/app/handoff.js:117`, `viewer/app/handoff-ops.js:203`, `viewer/app/chat-comparisons.js:24` | Approved archive and handoff gates. HTTP comparison commits before Archive's keep snapshot with stable image owner and basename. Old run projection filters obsolete rows. |
| Canonical role, API, router, guide and focused picker upkeep | This run | `protocol/app/sub-lead.md:334`, `protocol/app/worker.md:67`, `protocol/app/verifier.md:100`, `protocol/app/cards.md:227`, `protocol/app/lead.md:1810`, `machine/API.md:317`, `viewer/app/API.md:336`, `test-support/test-map.json:3` | Protocol rules, guide source remap, test support and final picker. |

## Deviations from plan

At the accepted renderer task's screenshot step, the active thread used the pre-feature machine and shared the two Built captures as existing image cards. The approved comparison references are in the earlier mockup-replies plan. The existing image command could not pair those titles across plans. The two references stayed in their original plan and were checked side by side against the captured renderer.

## Routers

- `machine/AGENTS.md` routes comparison authority, the runtime journal, exact plans and custody cleanup.
- `viewer/AGENTS.md` routes comparison workflow, publication, media and the compact/full public projections.
- `protocol/app/AGENTS.md` routes reporting, custody and sharing instructions to the owning roles and card contract.

## Validation evidence

The integrated build checks covered `340304d00e4626ab3321f54027e528a78c7013f8`. The later live launch-marker change was verified on the machine and viewer integration paths before this verification candidate.

**Custody**

`bash machine/test/run.sh machine/test/service.test.js machine/test/multi-repo-workspace.test.js machine/test/plan-files.test.js machine/test/hook-timing-lookup.test.js machine/test/package.test.js machine/test/assistant.test.js`

```text
# tests 218
# pass 218
# fail 0
# skipped 0
```

**Hub**

`npm --prefix viewer test -- test/app-hub.test.js test/app-mockup-cards.test.js test/app-mockup-access.test.js test/protocol-rules.test.js`

```text
# tests 306
# pass 306
# fail 0
# skipped 0
```

**Chat**

`npm --prefix viewer test -- test/app-chat.test.js test/app-chat-wire.test.js test/app-session-history.test.js`

```text
# tests 104
# pass 104
# fail 0
# skipped 0
```

**Lifecycle**

`npm --prefix viewer test -- test/app-uploads-archive.test.js test/app-kept-files.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js`

```text
# tests 129
# pass 129
# fail 0
# skipped 0
```

**Browser**

`npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-chat-stability.spec.js test/app-spot-comment.spec.js`

```text
  1 skipped
  297 passed (4.7m)
```

**Final exact marker and provider fallback**

`bash machine/test/run.sh machine/test/comparison-launch.test.js machine/test/comparison-fallback.test.js machine/test/comparison-runtime.test.js`

`npm --prefix viewer test -- test/app-comparison-fallback.test.js test/app-comparison-publication-integration.test.js`

```text
machine: 13 passed, 0 failed
viewer: 7 passed, 0 failed
```

**Picker and source audit**

`node test-support/pick-tests.js --base be105cff311f4e3129934264e79c6c69a27b378f --head 5966e6ea85cbe6b9f2df2fb8cb5af29e74e7a821` returned the configured machine, viewer, and supporting suites. `git diff --check be105cff311f4e3129934264e79c6c69a27b378f..5966e6ea85cbe6b9f2df2fb8cb5af29e74e7a821` passed. The isolated picker suite passed 22 tests. The final guide remap refreshed 46 citations, with the two changed-block endpoints checked against the current code and role instructions.

### Check Once Built

1. End a verifier after it reports a screenshot in its TMPDIR. Hold intake through the normal cleanup grace period, then resume it. The source survives the sweep and the original screenshot appears once when shared.

   The real-machine/real-hub fixture `app-comparison-publication-integration.test.js` held the authenticated verifier intake route while accepting the original report event, ended the verifier, swept past its configured grace and checked the original bytes. It then resumed intake and shared the exact full roster through the real local checkpoint route. Reconciliation and replay produced one committed row. The published file's HTTP response matched the original capture bytes.

3. Restart the machine after deferred cleanup removes the first worker member worktree and before its removal flag is saved. The job recognizes the first removal and applies the stopped and merged checks to each remaining member.

   `machine/test/comparison-worker-cleanup.test.js` used real Git repositories and a real custody journal. The first target was absent on disk and from `git worktree list` before restart, while the journal still had its false removal flag. Replay refused mismatched instance, active tmux, non-stopped worker, a still-listed worktree and an unmerged remaining branch. It then completed the exact remaining removal.

4. Publish a grouped Built image after the sharing sub-lead ends. Archive keeps the file by the stored image owner. Full chat, compact chat and Files omit the owner and local source path from their public image data.

   The hub HTTP fixture began with an ended sharing sub-lead. It accepted the exact machine-admitted report, persisted its image card with that owner, and saw the published basename in the real Archive request before machine publication acknowledgement was required. Full and compact responses projected the safe image card used by Files and omitted the owner and source path. The fixture also blocked a late proof across Archive, checked denial of unpublished file access and replayed only the original receipt.

5. Share a still-available managed capture from a stopped verifier through a replacement sub-lead on the standalone path. The authorized capture works. Screen state and authentication files are refused without exposing private paths or contents.

   `machine/test/upload-source-integration.test.js` used authenticated launches, isolated credential fixtures and a stopped verifier's registered capture. The replacement shared the authorized file through the ordinary image route and refused screen state, credentials and aliases. Hub launch integration checked saved standalone ancestry independently.

Check 2 belongs to the approved archive and handoff follow-up.

### Full run and later checks

The first Full run failed on the fourth verified candidate. Its exact summary and the confirmed baseline failure are recorded in Remediation 4. The second Full run passed eight suites and surfaced a Projects board browser failure. Remediation 5 records that run, the baseline comparisons and the targeted fixture repair. The third Full run surfaced a delayed-intake integration fixture state race. Remediation 6 records the finding. Remediation 7 repaired two viewer Node timing tests from the fourth run. The fifth Full run passed every suite, as recorded below.

## Known gaps / residual risks

Comparison-specific archive and handoff boundary recovery, structured handoff and retention guarantees are covered by the dependent follow-up.

## Remediation rounds

### Remediation 1

Both independent verifiers checked `36e5c14e725b882a49330bbcadf76c8fb850c69a` and confirmed Checks Once Built 1, 3, 4 and 5. GPT found six gaps in report labels, Mockup retry, exact references, screenshot delivery, desktop geometry and guide citations. Claude independently reproduced two failing custody tests with `CODEX_HOME` initially unset (216 pass, 2 fail). The same `service.test.js` baseline run on `be105cff311f4e3129934264e79c6c69a27b378f` passed 187/187. Claude passed the hub (306), chat (104), lifecycle (129) and browser (297 with one skip) commands. The Gemini verifier request resolved to Claude, a different provider from the first verifier, so both reports were used.

[Remediation 1](REMEDIATION-1.md) records the seven findings. The original reviewer captures were saved before stopping each verifier and posted after both reports arrived. Standalone Built cards linked from chat are `9b1e0a40-7279-4daf-9013-1fd09b0e512f`, `1c1ece11-9a9c-413c-b273-7dd0a02f18ae`, `e9a9247e-93e5-4b29-bbd3-5aabd62114e1` and `bb95a2a5-53b1-4225-86a8-d24a76ccb8d6`. The installed standalone upload path returned 422 for cross-plan v3 pairings. The approved mockups remain linked in PLAN.md.

The remediation workers closed all seven gaps. Independently rerun checks passed 21 machine plus 20 hub exact-reference checks, 77 protocol checks, the approved custody command with provider roots initially unset (218), hub command (306), chat command (104), and lifecycle command (129). The initial renderer worker passed 303 browser tests with one skip. The starter's repeat of that superseded renderer revision exited 143 without an assertion failure. Its merged replacement independently passed 20 targeted comparison browser cases across Chromium and Firefox, including 503/reselection, 404, stale response and geometry. The combined diff check passed.

The accepted renderer captures are `8d487b2b-f699-4bc6-8633-b96d6e0fff35` (desktop) and `b665427f-216f-4cc8-b0f2-707e297f9541` (phone). The desktop comparison is approximately 810 px wide in the live shell. The captures use the visual fixture's reference byline. Authentic worker and verifier bylines were checked separately through compact and full chat. The exact integrated checks and verdicts are recorded below.

### Remediation 2

The starter and the two independent verifiers again checked the exact integrated candidate `7ea979d810dcf4dbe17c19243eaabe8fa16552cf`. The starter passed custody with provider config roots unset (218), hub (306), chat (104) and lifecycle (129). The exact focused browser command exited 1 with 303 pass, 2 fail and 1 skip. Chromium and Firefox both reproduced replacement of the same iframe after an off-page projection updated a recovered Mockup. Claude reproduced both failures three times and independently passed the picker machine command (237). GPT separately confirmed that available Mockup fallback still failed on a second media request, full-size Retry failed to make a read, and a padded summary could reject an otherwise valid sealed envelope. Claude and GPT also reproduced displaced guide citations. The overlay timing failure reported once by GPT passed its focused comparison-commit and candidate reruns.

Checks Once Built 1, 3, 4 and 5 passed on the exact commit in both verifier reports. Both agreed the v3 pane arrangement and geometry passed. The original captures were saved before the verifiers stopped and shared when both had reported. The GPT Built card IDs are `12c93bfb-16f0-40f9-a227-4ad3b4380173` and `17ca01e8-bc5c-4ec8-abf6-25ed0a2e763e`. Claude's are `7b5148fe-8a21-49da-a095-1c55af02dab0` and `74204aa2-79e9-49fb-85c5-8dd6d36404f0`. [Remediation 2](REMEDIATION-2.md) records the merged findings and tasks.

The second remediation checked the authorization, recovery and stable identity of the exact Mockup response. The renderer embeds the single authenticated response under the existing sandbox and restrictive inline HTML policy. Independent starter reruns passed 40 comparison browser cases and 41 route cases. The off-page retry test in each browser verified that a later available report projection preserves the original iframe. The full-size retry fixture used a compact target that stayed retryable until the exact media response was read, then checked visible recovered content and focus. Protected, wrong-entry and inactive inline requests were refused.

The padded-captions patch passed 22 machine and 11 hub cases, including an unsealed persisted checkpoint, valid sibling capture, normalized public text and sealed replay. The merged guide remap updated 25 Source rows in eight files. The starter passed 77 focused protocol tests and the scout confirmed the cited renderer and sidebar anchors. The combined branch diff check passed. Fresh exact-revision focused checks, independent verification and the Full run are recorded after this section.

### Remediation 3

The starter and both independent verifiers passed the five approved focused commands on `6da52d227ac30bf0c818637c3222f82d4a69833f`: custody 218, hub 306, chat 104, lifecycle 129, browser 307 with one existing Firefox touch skip. The retry picker machine command passed 51. Both independently confirmed Checks Once Built 1, 3, 4 and 5, exact chat and full-size retry, stable mounted media across the poll, padded text, and the previously reported guide anchor fixes. GPT also measured both v3 references and verified delayed intake with distinct captured bytes. Its original screenshots were saved privately before retirement and shared when both verifiers reported. The Built cards are `b9e741c3-3c65-4c41-918c-58d1e6db5fcf` (desktop) and `e7abcf1a-22f0-4a97-b378-e5c26cf27ca6` (phone).

Both returned FAIL. GPT found a new distinction lost within the strict exact Mockup reader and route: a temporarily unreadable previously pinned file returned terminal 404, and a confirmed deleted pending file returned retryable 503. Both found additional specific displaced citations outside the reproduction targets resolved in earlier rounds. [Remediation 3](REMEDIATION-3.md) records the findings and planned tasks.

The starter reran the verifier's exact authenticated HTTP/browser reproduction after the fix. In both Chromium and Firefox a temporarily unreadable pinned file returned 503. A confirmed deletion returned 404 after Retry in both the chat and full-size views. The same authorized response mounted once, and the stored retryable exact target recovered after permissions were restored. The sibling fixtures confirmed 28 Node cases and 32 browser cases, including ambiguous remote failure, typed absence or refusal, safe retry and no premature legacy fallback. The guide audit compared 415 original citations into changed files from the approved comparison base, corrected the six raised anchors and passed 77 protocol tests. The starter and scout checked the affected cites against their actual code.

### Remediation 4

The fourth independent round checked `6ffad8161631642e785f71e96d61c8c8e1d6827c`. Both confirmed Checks Once Built 1, 3, 4 and 5, the physical temporary-read and deletion outcomes, and the six guide corrections. Claude returned PASS. GPT reproduced a terminal 404 after manually removing read permissions from an object inside a local Git database. Restoring its permissions and reopening the page returned identical bytes at the original SHA and digest. The accepted risk was recorded as `verification-4` because the reproduction modifies a private Git object, and ordinary worktree permission and remote failure scenarios are retryable. GPT's original desktop and phone captures were privately saved before retirement and shared as Built cards `59a3d4b3-738a-4987-ba18-8bf323bfdae4` and `44c6254a-c940-4efa-bc39-08ff696d07e7`.

The five exact approved commands passed on the candidate: 218 custody, 306 hub, 104 chat, 129 lifecycle, 307 browser with one existing skip. The initial desktop overlay scroll assertion failed, three focused Chromium repeats passed, and the entire approved browser rerun passed. The retry picker passed 100 viewer and two machine checks.

The first Full run used an isolated checkout at that exact SHA so the PLAN-only risk record did not move its tested commit. It revealed additional required fixes. The two exact standalone post-verification cancellation cases and the Compact Agents succession test failed on this SHA and passed on the comparison base. A desktop legacy picture-return browser assertion opened the generic thread picker before the exact link was installed. An isolated Kimi fatal-stop assertion failed because its prototype-only fixture lacked the new service map. The machine suite also timed out with the Windows stop and archive test active. Its isolated candidate run stalled at the same test, while all eight Windows tests passed on the comparison commit. [Remediation 4](REMEDIATION-4.md) records those failures and tasks. The Projects discovery retry timeout reproduced with the same test and error on the comparison base, and was recorded separately as a baseline failure.

The integrated Agents privacy projection passed 137 targeted cases. The legacy picture repair passed the existing 44-case focus, and six integrated browser checks preserved the exact return and delayed-script readiness in both engines. The 44 integrated browser assertions completed successfully before one outer runner returned 143; the six exact integrated cases then exited 0. All 37 comparison launch and standalone cancellation checks passed on the cancellation fix. Fresh independent verification and Full coverage are required on the repaired tip.

The Kimi fixture repair passed 29 direct and 216 broader machine checks. The Windows timing repair restored nonblocking copy reconciliation after Linux checkout removal. The starter and worker independently passed all 196 focused machine checks, including the exact Stop and Archive case and guarded comparison cleanup.

Original `summary.txt`

```text
commit 6ffad8161631642e785f71e96d61c8c8e1d6827c
suite viewer-browser exit 1 seconds 1639
suite viewer-node exit 1 seconds 425
suite machine exit 124 seconds 1204
suite test-support exit 0 seconds 80
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 16
suite install exit 0 seconds 40
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 36
```

Confirmed baseline evidence

```text
Comparison commit be105cff311f4e3129934264e79c6c69a27b378f
Candidate Full commit 6ffad8161631642e785f71e96d61c8c8e1d6827c
viewer-browser: [chromium] viewer/test/app-views.spec.js:1435 “discovery refresh rejects superseded results and retries failures”
Same candidate and comparison failure at line 1467: Locator #side-projects, expected substring "retry", timeout 5000ms. Both received "All projects6 · 2 need youfresh0proj-alphahub6 · 2 need youproj-alphanode-20".
Comparison command: npm --prefix viewer run test:browser -- test/app-views.spec.js --project chromium --grep 'discovery refresh rejects superseded results' --repeat-each 12
Comparison repetition 6 reproduced that exact error. No focused test or production code was changed in either checkout.
```

### Exact verification after Remediation 4

Claude Opus and GPT independently returned PASS on `99d4ec273dec2b6b1c9c7279e4b1529d4d5683af` against comparison commit `be105cff311f4e3129934264e79c6c69a27b378f`, using the failed Full commit `6ffad8161631642e785f71e96d61c8c8e1d6827c` as their retry picker base. Both confirmed Checks Once Built 1, 3, 4 and 5. GPT additionally verified archive retention by comparing the original bytes and checked that the old group disappears from active chat after Advance while the screenshot title survives. Ordinary authenticated worktree failures retried on their exact binding, while physical deletion returned 404. Check 2 remains with the archive and handoff follow-up.

The starter ran all five approved commands on the exact commit. Custody passed 218, hub 306, chat 104, lifecycle 129 and the browser rerun 311 with one existing Firefox touch skip. Each final command exited 0. The first browser attempt passed 309 with one skip and had two failures. Chromium Jump to latest reproduced the same missing `#card-history-239` and 5 s timeout on the comparison commit, with four identical failures in six isolated repeats. Firefox phone overlay anchoring passed six isolated repeats on the candidate and then passed in the whole approved command.

Claude passed 257 machine and 208 viewer retry checks, 44 focused browser checks in Chromium and Firefox, 48 repeated picture-return checks and six upload/Windows sweep checks. GPT passed 242 machine and 58 viewer retry checks, all six exact picture-return checks across both browsers, and an independent gated Windows Stop and Archive check. The Windows tests demonstrate that Stop returns while cleanup is pending and Archive waits for the same cleanup. Both verified the Compact Agents projection, standalone cancellation, Kimi fatal stop and exact picture-return regressions recorded in [Remediation 4](REMEDIATION-4.md). The starter and both verifiers passed the diff check.

Both verifiers captured the approved 390 × 844 phone and 1440 × 900 desktop views, and GPT confirmed the 320 px single-column layout in both browsers. The original captures and logs were saved privately before their sessions stopped. After both reports arrived, the current standalone install rejected cross-plan pairing with HTTP 422, so the original Built captures were shared through existing image cards. Claude desktop and phone are `67c6431a-65cc-4a1c-ad2e-4ab030382eb3` and `45814131-0eee-470c-bb15-789f9087592d`. GPT desktop and phone are `ac0f13e6-919b-4f8a-8a0a-493bd685c08e` and `d385f7ae-d164-4834-a6e5-445eeaff73f9`.

### Remediation 5

The second Full run passed all 2,566 viewer-node tests and 1,489 machine tests with two existing skips. The Windows cleanup and Archive case passed within the machine suite. The browser run passed 3,134 tests, with 57 existing skips and five failures. Four failures reproduced with the same error on the comparison commit. The remaining Projects board gesture failed during acquisition of its second target after a redraw and went to [Remediation 5](REMEDIATION-5.md). Ninety-two isolated baseline repetitions and four full-file baseline runs passed the exact phone case.

Second Full run `summary.txt`

```text
commit 99d4ec273dec2b6b1c9c7279e4b1529d4d5683af
suite viewer-browser exit 1 seconds 1463
suite viewer-node exit 0 seconds 567
suite machine exit 0 seconds 807
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 14
suite install exit 0 seconds 36
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

Confirmed baseline evidence

```text
Comparison commit be105cff311f4e3129934264e79c6c69a27b378f
Candidate commit 99d4ec273dec2b6b1c9c7279e4b1529d4d5683af
viewer-browser: [chromium] viewer/test/app-chat-stability.spec.js:1030 “an anchored reader can jump to latest after a multi-page append”
Same candidate and comparison failure at line 1048: Locator #card-history-239, expected visible, timeout 5000 ms, element(s) not found.
Exact focused command in each checkout: npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js --project chromium --grep 'an anchored reader can jump to latest after a multi-page append' --repeat-each 6 --workers=1
The comparison checkout reproduced the exact error in four of six repetitions. The candidate reproduced it in five of six repetitions. Neither checkout was changed.
Comparison commit be105cff311f4e3129934264e79c6c69a27b378f
Candidate Full commit 99d4ec273dec2b6b1c9c7279e4b1529d4d5683af
viewer-browser: [firefox] viewer/test/app-accounts.spec.js:747, :755 and :762
All three matching waiting-lead cases failed on the comparison checkout. The first two expect /^Waiting for GPT to refill, about \d/; the third expects /^Waiting for room, about \d/. Both revisions rendered the expected prefix followed by the weekday Thu instead of an initial digit, and all six failures timed out at 5000 ms on #lead-wait. Each fixture sets a refill three hours from runtime, which crossed into Thursday. Candidate time strings were Thu 12:09 AM and Thu 12:10 AM. Comparison time strings were Thu 12:11 AM.
Comparison command: npm --prefix viewer run test:browser -- test/app-accounts.spec.js --project firefox --grep 'a waiting lead (shows when the provider refills|pinned to a provider names it when the lead has none|with no provider anywhere says it is waiting for room)'
```

The final fixture repair uses Playwright’s tracked hover to resolve the active card and position the pointer before the existing 460 ms hold. Placement, PUT count, reload persistence, chevrons, breakpoint, and viewport assertions are unchanged. The worker and starter independently passed the complete 25-case Chromium board file and 12 repeats of the exact case. The scout confirmed the bounded action preserves the real pointer input. The app code was unchanged by this repair.

### Exact verification after Remediation 5

Claude Opus and GPT independently returned PASS on `757faf60d9c61ebfe8ccab56467c37df755dbf8b`. The picker base was the failed Full commit `99d4ec273dec2b6b1c9c7279e4b1529d4d5683af`, and the comparison commit was `be105cff311f4e3129934264e79c6c69a27b378f`. Both passed the documented 25 Chromium board cases, 12 exact phone repeats and the full browser picker file (49 passed, one existing Firefox touch skip). Claude's first picker run hit a one-time Chromium phone setup failure in the lane-checkbox test. The exact rerun and 20 focused repeats across both engines passed. GPT's interrupted command wrappers were replaced with clean reruns. The only code change since the preceding verification is one browser fixture helper. Claude scoped its reread and reruns to that fixture. GPT reran all five approved Spec commands and the applicable integrated check rows.

GPT's exact approved commands exited 0, with custody 218, hub 306, chat 104, lifecycle 129, and browser 311 with one existing Firefox touch skip. GPT independently confirmed Check Once Built rows 1, 3, 4 and 5, including delayed original bytes, partial worktree removal recovery, Archive ownership and public image field omission, and replacement standalone sharing with protected-source refusal. GPT also verified that Advance drops the old group and retains the title. The starter repeated the exact integrated test set on this tip, with 11 viewer checks and four machine checks passed.

GPT compared the live pane and list geometry with the approved v3 references at 390 × 844 and 1440 × 900, and verified Built-first stacking at 320 px in both browsers. The original captures and logs were saved privately before stopping each reporter. After both reports arrived, the installed standalone path returned HTTP 422 for the cross-plan mockup references. The originals were shared as Built cards `7de9a36e-9725-4535-b33e-7b68aeb43e26` (desktop) and `7d01f8f2-ef63-4172-b0fd-da05e55ce0f7` (phone).

The starter passed the same five approved commands with 218 custody, 306 hub, 104 chat, 129 lifecycle, and 311 browser tests with one existing skip. The first browser attempt reproduced the exact desktop overlay drift from the comparison checkout, 40.828125 px against a limit of 1 px at `app-mockups.spec.js:1250`. The second hit a Firefox gallery-heading focus failure at `app-mockups.spec.js:1306`, which passed 12 isolated repeats on both commits. The third complete approved browser attempt exited 0.

### Remediation 6

The third Full run used five browser workers. The viewer Node suite failed the delayed-intake integration fixture on the exact verification commit, before it could observe pending intake. [Remediation 6](REMEDIATION-6.md) records the isolated test history and the required single-writer fixture repair. The suite code stayed at the exact checked revision while the remediation document was committed. The viewer Node suite passed 2,565 tests and failed this one. The machine suite passed 1,489 with two existing skips, and every supporting suite exited 0. Browser passed 3,132 with 57 existing skips. All seven browser failures matched the comparison commit by test and error. The repair landed as `4c346b4f5`: the fixture seeds the planned thread, bindings, machine sessions and original capture before the viewer starts, so the real Hub child is the only writer, and it waits on the real Hub retry timer. The starter passed the four-file focused command (15 tests), 12 isolated repeats of the exact case and `git diff --check`. The custody, checkpoint, replay, original-bytes and privacy assertions are unchanged.

Third Full run `summary.txt`

```text
commit 757faf60d9c61ebfe8ccab56467c37df755dbf8b
suite viewer-browser exit 1 seconds 1450
suite viewer-node exit 1 seconds 372
suite machine exit 0 seconds 723
suite test-support exit 0 seconds 87
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 76
suite sudo-helper exit 0 seconds 8
suite secret-helper exit 0 seconds 35
```

Confirmed baseline evidence

```text
Comparison commit be105cff311f4e3129934264e79c6c69a27b378f
Candidate Full commit 757faf60d9c61ebfe8ccab56467c37df755dbf8b
viewer-browser: [chromium] viewer/test/app-accounts.spec.js:747, :755 and :762
All three exact waiting-lead cases reproduced in the Chromium comparison checkout. Both commits timed out at 5000 ms on #lead-wait because the date after the expected prefix starts with Thu instead of a digit. Candidate Thu 12:57 AM, comparison Thu 12:58 AM or Thu 12:59 AM. First two patterns expect /^Waiting for GPT to refill, about \d/ and the third expects /^Waiting for room, about \d/.
Comparison command: npm --prefix viewer run test:browser -- test/app-accounts.spec.js --project chromium --grep 'a waiting lead (shows when the provider refills|pinned to a provider names it when the lead has none|with no provider anywhere says it is waiting for room)'
Comparison commit be105cff311f4e3129934264e79c6c69a27b378f
Candidate Full commit 757faf60d9c61ebfe8ccab56467c37df755dbf8b
viewer-browser: [firefox] viewer/test/app-accounts.spec.js:747, :755, :762 and :770
All four waiting-lead assertions fail in both revisions with a 5000 ms #lead-wait timeout. The first two expect /^Waiting for GPT to refill, about \d/ and the third expects /^Waiting for room, about \d/. All three received their expected prefix and Thu before the time, around Thu 01:07 AM. The fourth expects /^Waiting for default to refill, about \d/. It received exactly "Waiting for default to refill, about Thu 12:07 AM" in both revisions.
Comparison commands: npm --prefix viewer run test:browser -- test/app-accounts.spec.js --project firefox --grep 'a waiting lead (shows when the provider refills|pinned to a provider names it when the lead has none|with no provider anywhere says it is waiting for room)'
and npm --prefix viewer run test:browser -- test/app-accounts.spec.js --project firefox --grep 'a limited running lead names the account'
```

### Exact verification after Remediation 6

Claude Opus and GPT independently returned PASS on `d3ff9cfdb68e61dd38c0ba262fa8f364df40b8fe`, with picker base `757faf60d9c61ebfe8ccab56467c37df755dbf8b` and comparison commit `be105cff311f4e3129934264e79c6c69a27b378f`. Both confirmed that the repaired fixture leaves the live viewer Hub as the only writer after startup. They also confirmed that Check Once Built row 1 still proves the pending intake, custody past the grace, the real Hub retry, the checkpoint and replay, the original bytes and the public privacy checks. Each passed the four-file focused command (15 tests), 12 isolated repeats of the exact case and `git diff --check`. The picker selected only the whole viewer Node and browser suites, which the Full run covers.

### Remediation 7

The fourth Full run on `d3ff9cfdb68e61dd38c0ba262fa8f364df40b8fe` passed every suite except viewer Node, including the whole browser suite with no failures. Viewer Node passed 2,564 of 2,566 tests. [Remediation 7](REMEDIATION-7.md) records the two timing failures. Neither reproduced in isolated repeats on either commit, or in one complete viewer Node rerun on each commit.

Fourth Full run `summary.txt`

```text
commit d3ff9cfdb68e61dd38c0ba262fa8f364df40b8fe
suite viewer-browser exit 0 seconds 1239
suite viewer-node exit 1 seconds 368
suite machine exit 0 seconds 752
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 16
suite install exit 0 seconds 37
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

Baseline attempts

```text
Comparison commit be105cff311f4e3129934264e79c6c69a27b378f (clean clone at that commit)
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node --test viewer/test/*.test.js
# tests 2499  # pass 2499  # fail 0
Candidate d3ff9cfdb68e61dd38c0ba262fa8f364df40b8fe, same command: # tests 2566  # pass 2566  # fail 0
lifecycle.test.js "a post-bind .server rename failure ..." isolated: 6/6 pass on each commit
app-planning-experience.test.js "S4 answers during a held draft ..." isolated: 4/4 pass on the candidate, 3/3 on the comparison commit
```

Both fixes are test-only. R7-1 (`viewer/test/lifecycle.test.js`) now proves rollback from the child server's own `close` event instead of probing a port another test may reuse. The exit code and `.server` absence assertions are unchanged. The starter passed the file (31 tests), 12 exact repeats and the diff check. R7-2 (`viewer/test/app-planning-experience.test.js`) raised S4's per-wait deadline from 20 s to 60 s and its test timeout to 1,800 s, with every step and assertion unchanged. The starter passed the file and 12 exact repeats.

### Exact verification after Remediation 7

Claude Opus and GPT verified `e3d45a2998e5eab6454b0f644b0c6120f4052e9d` with picker base `d3ff9cfdb68e61dd38c0ba262fa8f364df40b8fe` and comparison commit `be105cff311f4e3129934264e79c6c69a27b378f`. Both passed the picked retry command (32 tests) and 12 isolated repeats of each exact case, and both diff checks exited 0. Each confirmed by mutation that the lifecycle test fails when the server never closes its listener. GPT also showed that a replacement listener on the released port leaves it passing, and that withholding the first S4 question still fails at the deadline with the original message. GPT reported that the lifecycle test fails when `TMPDIR` contains a space, because the observer path is unquoted in `NODE_OPTIONS`. That condition is a rare path, recorded in Accepted Risks as verification-8. Neither verifier reported any other gap.

### Full run

The fifth Full run tested `ae6f3d299e5869dfbce21289099d9b38348cb89c`. It differs from the verified commit `e3d45a299…` only by the PLAN.md Accepted Risks and Log record. Every suite exited 0, with no failures to compare against main.

Fifth Full run `summary.txt`

```text
commit ae6f3d299e5869dfbce21289099d9b38348cb89c
suite viewer-browser exit 0 seconds 1231
suite viewer-node exit 0 seconds 369
suite machine exit 0 seconds 761
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 15
suite install exit 0 seconds 37
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

### Pull request #361 merge verification

The pull request conflicted with main after the fifth Full run. The merge retained both guarded comparison launch receipts and main's split-quota admission and retirement. It keeps the report attempt stable across dispatch replacement and rechecks both IDs where they serve different purposes. The new machine and hub regression checks passed. The independent verifier at `f7a4c28cd` passed all approved functional commands and targeted merge checks, and found one displaced guide citation. The second verifier passed on `475875c5a`, which changes only that citation.

The Full run on the merged candidate passed eight suites. The one browser failure also occurred on comparison commit `91316a22d0e501b0f3fd540fed317cc06b370a1e`. Chromium test `background-network.spec.js:219` timed out in no assertions. It failed immediately at line 233:111 when comparing the new background preview image with its earlier captured DOM identity. The assertion expected true and returned false. The same test and error occurred in 10 of 72 repetitions on main with six browser workers on two CPUs. The test, settings editor and background controller are identical on both revisions. The candidate browser suite passed 3,147 tests and skipped 57. The viewer Node suite passed 2,713 tests.

Merged candidate Full run `summary.txt`

```text
commit 475875c5a1c6a42da433d6b374b0e2ec78b83bb4
suite viewer-browser exit 1 seconds 1375
suite viewer-node exit 0 seconds 448
suite machine exit 0 seconds 745
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 78
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

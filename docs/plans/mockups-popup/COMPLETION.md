---
slug: mockups-popup
date: 2026-12-11
implemented-by: "Standard (Claude Sonnet 5.5), accepted by sub-lead (GPT-6.2 Sol)"
verified-by: []
---

# Completion Report — View and comment on mockups in one popup

## Initial Spec coverage

The table records the implementation before independent verification 1. The repairs and their current source references are in Remediation 1 below.

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Desktop dark, 1440 × 900, wide original fitted at 78% | this run | `viewer/pages/thread.css:1045`, `viewer/pages/thread.css:1084`, `viewer/pages/picture-viewport.js:65` | Exact approved desktop capture, geometry and scale assertions at `viewer/test/app-mockups.spec.js:1918` |
| Phone light, 390 × 844, 100% zoom and placed draft | this run | `viewer/pages/thread.css:1131`, `viewer/pages/thread.css:1145`, `viewer/pages/diagram.js:126` | Exact approved phone capture and 390px and 320px layout checks at `viewer/test/app-mockups.spec.js:2190` |
| Gallery header, legacy gallery, designer reply, Files and standalone open the exact screen with version context where available | this run | `viewer/pages/thread.js:1487`, `viewer/pages/thread.js:3356`, `viewer/pages/thread.js:3452`, `viewer/pages/thread.js:3959`, `viewer/pages/thread.js:4093`, `viewer/pages/thread.js:4106`, `viewer/pages/thread.js:4851` | Focused browser checks for current, historical, missing version, non-compact and single-screen openers |
| Approval opens its frozen order and respects question availability | this run | `viewer/pages/thread.js:4005`, `viewer/pages/thread.js:4106` | Desktop and phone approval group tests covering pending, settled, imported, withdrawn and replaced states |
| Comparison and legacy image Mockup halves preserve their distinct file, dimensions and route | this run | `viewer/pages/thread.js:3779`, `viewer/pages/thread.js:4041`, `viewer/pages/thread.js:4065`, `viewer/pages/thread.js:4894` | Comparison retry and terminal cases, legacy image-pair and exact route tests, Check Once Built 1 |
| Direct picture URLs, Built screenshots and other artifacts keep their routes and gestures | this run | `viewer/pages/thread.js:4093`, `viewer/pages/thread.js:4849`, `viewer/pages/picture-viewport.js:19`, `viewer/pages/diagram.js:136` | Focused picture, screenshot, chat stability, spot-comment and picture-zoom specs |
| Version history and popup Files actions stay scoped to the selected original, including PNG failure and thread Files handoff | this run | `viewer/pages/thread.js:4150`, `viewer/pages/thread.js:4218`, `viewer/pages/thread.js:4229`, `viewer/pages/thread.js:4308` | Exact HTML and PNG routes, held PNG failure while switching, version history and thread Files entry tests |
| Closing restores reading position and focus, including phone Files fallbacks and desktop aside | this run | `viewer/pages/thread.js:1625`, `viewer/pages/thread.js:4119`, `viewer/pages/thread.js:4184`, `viewer/pages/thread.js:4245` | Phone entry, Files Close and thread-header fallback tests, Check Once Built 3 |
| The themed canvas uses the sandboxed original at its declared size and handles scroll, pan, fit, actual size, zoom, pinch and keyboard input | this run | `viewer/pages/mockup-popup.js:49`, `viewer/pages/mockup-popup.js:89`, `viewer/pages/picture-viewport.js:65`, `viewer/pages/picture-viewport.js:144`, `viewer/pages/picture-viewport.js:256` | Both themes, sandbox, both wheel axes, touch and mouse movement, explicit zoom controls and scoped shortcuts |
| Controls and composer remain reachable while resizing and while the phone keyboard offsets and shrinks the visual viewport | this run | `viewer/pages/thread.js:4189`, `viewer/pages/thread.css:1145` | Narrow phone and visual-viewport-only keyboard simulation at `viewer/test/app-mockups.spec.js:2315` |
| Place a point or area, place at center by keyboard, then pan or move the original mark while retaining its draft | this run | `viewer/pages/mockup-popup.js:62`, `viewer/pages/mockup-popup.js:100`, `viewer/pages/diagram.js:157`, `viewer/pages/diagram.js:239`, `viewer/pages/picture-viewport.js:199` | Open composer, pin and rectangle, keyboard placement through Send, outside-center disabling, one-finger pan, pinch and Move pin |
| Send original coordinates with the exact artifact name, preserve per-original drafts and keep a failed send available for retry | this run | `viewer/pages/thread.js:4041`, `viewer/pages/thread.js:4273`, `viewer/pages/diagram.js:97`, `viewer/pages/diagram.js:227` | Exact-coordinate send after zoom and pan, cross-screen and reopened drafts, failed send and retry |
| Normal polls preserve the open original, viewport and draft. Unavailable originals stay identified with artifact actions disabled | this run | `viewer/pages/thread.js:4058`, `viewer/pages/thread.js:4065`, `viewer/pages/thread.js:4308`, `viewer/pages/mockup-popup.js:139`, `viewer/pages/mockup-popup.js:157` | Held comparison response, gallery/version disappearance, exact comparison and image withdrawal, all Check Once Built rows |
| User guide, index and affected source references | this run | `docs/guide/asides-diagrams-mockups.md:43`, `docs/guide/README.md:158`, `viewer/AGENTS.md:103` | Guide and source reference review |

## Initial deviations from plan

The built capture uses the active app palette, including its Close and Send accent. The desktop rail keeps the existing changed and unchanged version labels. Longer phone screen names and status text can wrap, and the zoomed sample can show a different crop depending on how it was panned. The accepted capture pair is at the exact approved viewport sizes.

## Routers

`viewer/AGENTS.md` records the popup's canvas module and the shared viewport ownership, alongside the thread's opener, selection and dialog responsibilities.

## Validation evidence

Implementation commit `b2b4923e091b4427dfa4058b903ab2697a6b084b`. The acceptance checkout matched all eight committed viewer files after the final shared-composer assertion was copied. Source guides and tests passed `git diff --check`.

```bash
npm --prefix viewer run test:browser -- app-mockups.spec.js app-picture-zoom.spec.js app-spot-comment.spec.js app-pictures.spec.js app-chat-stability.spec.js app-screenshot-view.spec.js
```

```text
Running 456 tests using 2 workers
2 skipped
454 passed (11.5m)
exit 0
```

The complete focused run used the final product files and assertions through the visual correction. The final commit added one shared-composer-order assertion. Both browsers passed that case and the adjacent legacy focus, desktop fit and phone layout cases in the delta run.

```text
10 passed (13.5s)
exit 0
```

An earlier run on the second candidate had three existing timing failures. The same comparison commit, `5f5ef6a524c7c559560e5d37ced7a71830df3384`, reproduced Chromium jump-to-latest missing `#card-history-239` and both Firefox stored-reply position assertions with 40.4000244140625 px of drift against a 1 px limit. The later acceptance run passed all three. A separate worker run failed the Firefox legacy-focus case once. The worker's isolated repeat and the independent focused and delta runs passed it.

### Check Once Built

Integrated command on `1af19eef7a02744f76dbff372fcec3f15ea9f6ba`:

```bash
npm --prefix viewer run test:browser -- app-mockups.spec.js --grep 'a late comparison response after the popup closed|a selected original retracted by a poll while zoomed|with an open desktop aside and an unsent draft'
```

| Row | Integrated evidence | Result |
|---|---|---|
| 1 | `viewer/test/app-mockups.spec.js:1759`. Waited for the held comparison response to complete after reopening on another original. The new original, viewport, user text and pin stayed intact. Zoom shortcut changed the open viewer once. | Chromium and Firefox passed |
| 2 | `viewer/test/app-mockups.spec.js:2417`. Poll retracted the zoomed selection. It stayed selected and explicitly unavailable, retained the pin and draft, disabled artifact actions and never substituted a neighbor. | Chromium and Firefox passed |
| 3 | `viewer/test/app-mockups.spec.js:2625`. Opened from chat while a desktop aside held an unsent draft. Tab and Shift+Tab stayed in the popup. Escape closed it, focused the opener and preserved the aside draft. | Chromium and Firefox passed |

```text
6 passed (19.3s)
exit 0
```

### Full run and later checks

Independent Full verification passed on `e41cb9c5b155b608f614f927ec96091129a52d56`. The exact six-spec command exited 0 with 488 passed and two existing skips across Chromium and Firefox. Both browsers passed all three Check Once Built scenarios, the repaired scroll-anchor check, the legacy hash focus regression and the 404 → 503 → 200 comparison draft regression. The verifier also checked the corrected guide and four extra Firefox focus repeats. The desktop and phone comparison captures were checkpointed and published in round `e5384889-5f19-421e-b734-94b1e52f272c`, exact result `17e8eb3b-07ec-43c2-8faf-0af990ad3357`. The approved measured layout variances are recorded in Verification 3 below.

The full runner completed on the same clean commit. Its saved `summary.txt` is under `/tmp/mockups-popup-verification.o01WEi/full-e41cb9c5b`.

```text
commit e41cb9c5b155b608f614f927ec96091129a52d56
suite viewer-browser exit 1 seconds 1379
suite viewer-node exit 0 seconds 431
suite machine exit 1 seconds 775
suite test-support exit 0 seconds 81
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 88
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

The two nonzero suites each had one failure. Both failures reproduced at the comparison commit, `5f5ef6a524c7c559560e5d37ced7a71830df3384`.

| Suite | Exact failure reproduced on the comparison commit |
| --- | --- |
| Viewer browser | Firefox `app-project-board.spec.js:397`, “keyboard visibility save restores focus only when focus is lost.” At line 402 the checkbox remained enabled after the second Space press. The same `toBeDisabled` assertion failed in four of 48 comparison runs. The full browser suite had 3,313 passes and 57 skips. |
| Machine | `machine/test/name-guard.test.js:143`, “tool names do not dispatch outside connectors.” Candidate and comparison show the same `ERR_ASSERTION` for the two existing Gemini references in `viewer/pages/settings.js:2801` and `:2803`. The full machine suite had 1,576 passes and two skips. |

Full-run and comparison logs, including the exact Firefox failure contexts, are preserved under the run directory and the independent verifier’s scoped evidence directory.

## Known gaps / residual risks

Layout comparisons used real browser captures and geometry assertions. The comparison was reviewed visually. The task's optional uncommitted follow-up fixture edits were saved in scratch after its result. The stopped worker checkout was left in place because the cleanup command refused the dirty worktree.

## Remediation rounds

### Remediation 1

Independent verification 1 returned FAIL on `51a5465c1363c5bd5b75611bcc59e405848e1d81`. The seven findings are recorded in [REMEDIATION-1.md](REMEDIATION-1.md). Reconciliation of the original round preserved custody with zero missing sources and confirmed the exact verifier stop. The original completion was unresolved in the historical round. The saved FAIL report and capture set were retained.

| Finding | Repair at the integrated head | Check |
|---|---|---|
| Exact original unavailable | The popup probes the exact route and retains the selection, viewport and unsent draft when it goes away. Download and Send stay disabled until confirmed recovery. `viewer/pages/mockup-popup.js:20`, `:169`, `:196`, `:226` | Unchanged poll, 404 on reopen, and 404 to 503 to 200 while open in `viewer/test/app-picture-zoom.spec.js:784` and `:813` |
| Desktop dark | 24 px inset, 260 px rail, single-line 44 px rows, version-only badges, provenance in the accessible name and tooltip, and the approved key hint. `viewer/pages/thread.css:1048`, `:1095`, `viewer/pages/thread.js:4374`, `:4404` | 1440 × 900 at 78% Fit in `viewer/test/app-mockups.spec.js:1919` |
| Phone light | One-line short heading, deep-blue and white app primary colors, placed pin status and canvas hint. `viewer/pages/thread.js:4330`, `viewer/pages/thread.css:1056`, `viewer/pages/diagram.js:166`, `viewer/pages/mockup-popup.js:99` | 390 × 844 at 100% with a draft in `viewer/test/app-mockups.spec.js:2200`, and exact hint in `viewer/test/app-picture-zoom.spec.js:856` |
| Narrow controls | Toolbar wraps with the comment action still inside the dialog. `viewer/pages/thread.css:1064` | Resize across 600 px in `viewer/test/app-mockups.spec.js:2703` |
| Keyboard viewport | The dialog follows the offset visual viewport, and the short composer and actions scroll inside it. `viewer/pages/thread.js:4215`, `viewer/pages/thread.css:1158` | Fixed 844 × 390 layout and visually reachable actions in `viewer/test/app-mockups.spec.js:2725` |
| Open thread files | Existing desktop Files column expands and takes focus. Its toggle uses the live column state. `viewer/pages/thread.js:570`, `:4166` | Handoff from collapsed Files and first-toggle behavior in `viewer/test/app-mockups.spec.js:2765` |
| Files focus after resize | Closing the popup on desktop leaves the phone sheet closed and focuses a visible Files entry or the thread header. `viewer/pages/thread.js:4277` | Open and collapsed desktop column variants in `viewer/test/app-mockups.spec.js:2795` |

T2 was accepted at `3baed9628d7d970ee89ffd310ed2c442e780c11d`. The independent picture-zoom and screenshot specs passed with 97 passes and one existing skip. T3 was accepted at `f7878810b318578eb259dea71b775f9794413902`. The independent Mockups suite passed 224 cases on identical product files, and the final Files-toggle assertion passed in Chromium and Firefox. The comparison service marked both T3 screenshot entries unavailable. Raw worker captures were preserved for inspection, and the fresh verifier will capture both layouts independently from the integrated head.

Integrated check at `fc991dd84d9fcc1097a001886ad2b0d5fd8daaa8` used the approved desktop and phone layout tests, the three Check Once Built scenarios and the narrow, landscape and Files focus tests. All 20 cases passed in Chromium and Firefox. Check Once Built 1, 2 and 3 each passed in both browsers on the integrated product files.

The guide now gives the current unavailable-original behavior and says where to find provenance in the popup. The worker remapped the affected guide citations, and the sub-lead updated the popup module citations after integration.

### Remediation 2

Verification 2 and its same-slot recovery checked `e7e7648ac67d32b0c6f32aca1ee891728e0e6aea`. The original report was saved with its captures and exact stop. The recovery produced an accepted FAIL result, and its two capture entries were published. [REMEDIATION-2.md](REMEDIATION-2.md) records all of the findings addressed here.

| Finding | Final repair | Evidence |
|---|---|---|
| An open original during unchanged polls | The popup owns a bounded exact-route timer. It recognizes 404 and keeps the confirmed unavailable state through a 503 on reopen. `viewer/pages/mockup-popup.js:22`, `viewer/pages/mockup-popup.js:193` | Live 304 polls, reopen and confirmed recovery cases in `viewer/test/app-picture-zoom.spec.js:806`, `:826`, `:854` |
| Exact comparison draft continuity | The exact bound route is rechecked under unchanged polls. A displayed frame keeps its viewport and draft, and an unavailable reopen shows the draft read-only. A probe in flight cannot override thread retraction. `viewer/pages/thread.js:4057`, `viewer/pages/mockup-popup.js:177`, `viewer/pages/mockup-popup.js:198` | Comparison reopen, active 304/404/503/200 and held response tests in `viewer/test/app-picture-zoom.spec.js:909`, `:1066`, `:1099` |
| Earlier mockups retraction | The selected legacy original stays in its slot in the same set with its draft when retracted. `viewer/pages/thread.js:4368` | Real retraction poll and deliberate neighbor selection in `viewer/test/app-picture-zoom.spec.js:971` |
| Space-drag during placement | Space held on the focused placement button permits panning. A plain Space still activates the button. `viewer/pages/picture-viewport.js:262`, `:288` | Pan, activation, text entry and focus-loss cases in `viewer/test/app-picture-zoom.spec.js:1140`, `:1155`, `:1167` |
| Desktop dark and phone light | The desktop version badges share the approved green and the selected zoom uses the approved accent text. The phone composer has no empty error gap, Send wraps to two 14 px lines and the default light primary fill is `#1f6fb8`. `viewer/pages/thread.css:1060`, `:1073`, `:1106`, `:1198`, `:1203` | Exact layout, color, typography and position tests in `viewer/test/app-mockups.spec.js:1919` and `:2208` |
| Source references | The picture guide cites wheel zoom, pointer panning and Space handling at their actual locations. All guide references shifted by the final source diff were remapped. `docs/guide/asides-diagrams-mockups.md:35`, `:49` | Source diff and citation line review |

T4 was accepted at `a8220d054fde11fafe2102d87b4f13522613023a` after 101 independent passes and one existing skip. T5 was accepted at `24f26c67c8275327ecc227852b61bc36de92a037` after 224 independent passes. T6 was accepted at `8e22f26c019ab9c62c41959eab3f3449370d63a0` after 113 independent passes, one existing skip and six Check Once Built executions. T7 was accepted at `2a8334506f7c991114bcc769c1055a1c9d2d1630` after the worker's exact 224-test pass and the independent layout rerun. The earlier independent run on identical product files passed 222 cases and failed the obsolete Fit-fill assertion in both browsers. Its corrected layout assertions passed all four executions.

The integrated product at `b3c45d19eaf05c257e41bc3704afbe4511bd7cc1` passed all 40 targeted cases in Chromium and Firefox, covering both approved layouts, Check Once Built 1–3, narrow and landscape controls, Files focus, earlier and comparison retraction, exact-source recovery and Space-drag.

### Verification 3

The independent verifier checked `2a3b31f2779f0bb75c2f37548d46779ecb435869` and reported FAIL. The six-spec run returned 485 passed, two skipped and one Firefox focus failure. All three Check Once Built scenarios passed in both browsers. The machine tool-name guard produced the same error at the comparison commit.

| Finding | Observed on the checked commit |
|---|---|
| Approved desktop dark layout | At 1440 × 900, Close is 92 px wide against 82 px in the approved render. The extra gap beside × shifts History and Files left. |
| Approved phone light layout | At 390 × 844, Send comment is 146 px wide against 130 px in the approved render, and the pin is 5 px higher in the same crop. |
| Exact comparison draft on reopen | In both browsers, a comparison draft shown read-only after a 404 disappears when reopened during a 503. The popup shows Retry in its place. |
| Focused Firefox validation | The legacy-card deep link rendered the gallery heading but left it unfocused for the 5-second assertion. The three isolated candidate retries passed. The comparison commit passed 12 isolated retries and all 78 tests in its Firefox Mockups spec. |
| Guide wording | The picture entry still describes a separate page and wheel zoom for Open full size on a mockup. Current Mockups openers use the popup and its wheel pans. |

Collin chose **Accept layout differences** on card `0b646428-4529-4440-80f1-4734b28dfcef` after two remediation attempts. At 1440 × 900, the accepted desktop variance is the 92 px Close button versus the approved 82 px and the corresponding History and Files shift. At 390 × 844, the accepted phone variances are the 146 px Send comment button versus the approved 130 px and the pin sitting 5 px higher. The comparison draft, Firefox focus and guide findings remain required. Full verification and the full runner remain pending.

The original attempt’s exact reconciliation recorded unresolved completion with preserved custody and zero missing sources. Its exact stop was confirmed, and the report and four built and reference captures remain preserved. The same-slot recovery on the frozen commit produced an accepted FAIL receipt. Both recovery captures were checkpointed and published before the recovered verifier was stopped.

### Remediation 3

The independent focus probe held a same-origin image on the legacy deep link until the gallery heading had focus. Two preview card elements shared the fragment ID. After the held resource finished, Firefox moved focus to the body. In the isolated repair probe, omitting the fragment ID from both preview copies preserved focus through load in Chromium and Firefox. The fallback still resolved the legacy link to the gallery heading.

The isolated T9 candidate passed all 224 Mockups browser cases, four Firefox repeats of the held-load regression, and all ten combined cases for Check Once Built 1–3, legacy focus and the T8 comparison draft recovery. The candidate patch, guide patch, logs and bounded worker brief are saved under `/tmp/mockups-popup-verification.o01WEi`. These runs checked the candidate in a separate checkout based on `ab2894ac6`.

T8 landed as `b6e0521998dd460718723688a189d37291aafec4`. The exact comparison draft and pin stay visible and read-only after a confirmed 404 followed by a 503 on reopen. A successful original fetch makes the draft actionable again. The independent picture-zoom and screenshot checks passed 115 cases with one existing skip.

T9 landed as `3e8762ca139589c8018e12dd6c0f7dd7dbd2774e`. Only standalone card elements own fragment IDs. The app selects and focuses the gallery heading on the legacy link, and preview elements retain their card data. The held-load regression failed in Firefox when the duplicate IDs were restored. The worker’s exact 224-test run passed, both fallback tests passed independently in Chromium and Firefox, and the exact regression passed three independent Firefox repeats. The guide explains the popup opener, the wheel and the separate picture page. Its stale opener and popup source references were checked against the repaired files.

The integrated head at `7d6290c09f4af08f7702aa9be16260c0490190d5` passed all 14 targeted cases in Chromium and Firefox. The run covered Check Once Built 1–3, the legacy deep-link regression, the comparison draft’s 404 → 503 → 200 recovery, and both named layout fixtures. Independent Full verification and full-run coverage are pending.

### Verification 4 and fixture correction

Pass 4 checked `a5ad3f86197a198dcddffd75e4e96c949a61faef`. Its focused run returned 486 passed, two existing skips and two failures. The same Scroll Anchor test failed in both browsers before reaching its assertion, because it looked up a preview by the duplicate fragment ID removed by T9. It passed on the comparison commit. The run passed the legacy focus regression, the comparison draft repair and all Check Once Built scenarios. The original report and all six captures are preserved, and the original verifier’s exact stop was confirmed after custody. See [REMEDIATION-4.md](REMEDIATION-4.md) for the exact attempt.

T10 landed as `f1c69a44fd1f842a73553339f7564a5c6591c83d`. The fixture now finds the same preview through its existing card data. It preserves the scroll setup and assertions. The worker and independent Chat Stability runs each passed all 66 cases in Chromium and Firefox.

T11 landed as `1a724301bbf4e87025c87449c2c89a64f2076723`. The comparison fixture now waits for the exact route response with the current phase’s status. It retains the existing timer intervals and all view, draft and action assertions. The worker and independent picture-zoom and screenshot suites each passed 115 cases with one existing skip. The thread navigation guide and its index now identify which Files entries open the Mockups popup and which open the picture page.

The second exact pass 4 recovery returned the FAIL result on the frozen commit with the three historical findings recorded above. Both named captures were checkpointed and published under receipt `83319b33-b1be-4c87-b8b3-1a80e9e43a6c`. All earlier report and capture copies were preserved.

On `84a71c870cceca9ed17c99c52983554a09e4afdb`, the sub-lead ran the exact six-spec validation in Chromium and Firefox using three workers. Exit 0, 488 passed and two existing skips. The separate independent pass and full runner results are recorded above.

### PR merge verification

The merge with main was independently verified on `770e1bb5b1b6121a3f3dfbf1e1e9a98fabfe3c71`. Its six focused browser specs passed 490 checks with two existing skips. Both approved screen sizes and all three Check Once Built cases were confirmed. The merge preserved main's guide and queue changes, and shifted guide citations were checked against the merged source.

The full runner tested the same merge commit.

```text
commit 770e1bb5b1b6121a3f3dfbf1e1e9a98fabfe3c71
suite viewer-browser exit 1 seconds 1338
suite viewer-node exit 0 seconds 450
suite machine exit 1 seconds 732
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 79
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

All nonzero results reproduced on `0c4649ab100ffa668e70cbce121c4ccdfed85b1e`. The three account waiting-label cases in `app-accounts.spec.js` failed in Chromium and Firefox because the assertions expect a time beginning with a digit, and the next-day display begins with the weekday. The machine name guard reported the same two existing Gemini references on both commits. The other seven suites passed. The exact results and baseline notes are saved under `/tmp/wc-1000/c54a33a4d0a4/wc-mockups-pr376-full-retry.gLlWha`.

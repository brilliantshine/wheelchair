---
slug: mockups-canvas
date: 2026-12-29
implemented-by: standard / gpt-6.1-terra for every task (T5, T6, T8, T13 at effort high, T12 at effort xhigh)
verified-by:
  - round: 1
    lane: gemini / gemini-4-neon
    checks: standard / gpt-6.1-terra
---

# Completion Report — See mockups side by side

Paths are under `viewer/pages/` and tests under `viewer/test/` unless written in full. Code is as merged in `79d00834e`. Comparison commit: `75a9061681ac1d7684cabaa2e2ae2a2f297fefb6` (merge base with main after main was merged as `62f32e89`).

Test files are shortened: **views** `app-mockup-views.spec.js`, **split** `app-mockup-split.spec.js`, **board** `app-mockup-board.spec.js`, **opening** `app-mockup-opening.spec.js`, **html** `app-mockup-html.spec.js`, **mockups** `app-mockups.spec.js`, **layout** `mockup-layout.test.js`, **comparisons** `app-comparisons.test.js`.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| 2. Look of the seven agreed files, dark and light, desktop and phone | this run | `mockup-views.css:1-87`, `thread.css:1073,1081` | Screenshots compared with the agreed files at each task's checkpoint, by eye; views:129, split:462,847 for colours and alignment |
| 2. Toolbar rows at 1100px and on a phone | this run | `mockup-views.css:15-24` | views:574, split:91, opening:175 |
| 3. Switch is a labelled group with `aria-pressed`; hidden with one view on offer | this run | `mockup-views.js:260-322` | views:574 |
| 3. All screens offered for two or more; Built vs mockup offered when the selected screen has a built picture, and kept while open | this run | `mockup-views.js:151-160` | views:574, split:164 |
| 3. Header button and `#mockups` open All screens, first selected | this run | `mockup-views.js:5-7`, `thread.js:5139-5156` | opening:13, opening:98 |
| 3. Open this version opens All screens of that version | this run | `mockup-views.js:5-7`, `thread.js:5139-5156` | opening:158 |
| 3. Open full size, preview, Files entry and named link open One screen | this run | `mockup-views.js:5-7`, `thread.js:5125-5156` | views:19, opening:83,98 |
| 3. Built vs mockup card: pictures open the pair, Open Mockup opens One screen, fallbacks | this run | `thread.js:4744-4758`, `mockup-views.js:343` | split:483,541,779,793,812,828 |
| 3. A named screen brings the current or newest gallery version that holds it; else a set of its own | this run | `thread.js:5139-5152` | opening:83,147 |
| 3. One-screen set opens on One screen | this run | `mockup-views.js:155,300-322` | mockups (single-screen popup tests), opening:286 |
| 3. Version change keeps the view if offered; picks keep the view; Prev and Next hidden in All screens | this run | `mockup-views.js:151-180` | opening:63, views:709,755, split:164 |
| 3. Polls change nothing; a set shrinking to one becomes One screen; a withdrawn selected screen stays | this run | `mockup-board.js:309-367`, `mockup-views.js:151-230` | board:291, views:782,868, opening:228 |
| 3. Files downloads act on the selected screen, disabled when unavailable | this run | `mockup-views.js:41-88`, `mockup-popup.js:18-27` | views:755, split:740 |
| 3. Escape, Tab, closing, chat position and focus return | pre-existing, kept | `thread.js` popup frame | mockups, views:520 |
| 4. Opens in Use it; choice held while open, not saved | this run | `mockup-views.js:261,274-285` | views:438,709 |
| 4. Move is the former behaviour | this run | `mockup-popup.js:87-99`, `mockup-views.css:14` | views:362, `app-picture-zoom.spec.js` |
| 4. Use it: input reaches the mockup, zoom buttons work, empty canvas still moves | this run | `mockup-popup.js:87-99`, `mockup-views.css:14` | views:362 |
| 4. Both hints and the rail's key help | this run | `mockup-popup.js:100-105`, `mockup-views.js:292-299` | views:362 |
| 4. In the Tab order only in Use it | this run | `mockup-popup.js:93` | views:520, 362 |
| 4. Open comment blocks input, disables the switch, does not reload | this run | `mockup-popup.js:91-93`, `mockup-views.js:336-340` | views:362 |
| 4. Another screen, or returning, loads fresh | this run | `mockup-popup.js:227-242`, `mockup-views.js:89-134` | views:438 |
| 5. `srcdoc`, empty sandbox, existing download address, no route or header change | this run | `mockup-popup.js:63-80`, `mockup-board.js:134`, `mockup-html.js:35-54` | html:55,92, views:546 |
| 5. Links rewritten; `target`, `ping`, `download` removed; touch action | this run | `mockup-html.js:12-32` | html:55,92,148 |
| 5. Standards or quirks mode kept | this run, see deviation D | `mockup-html.js:32-33` | html:92 (doctype text) |
| 5. One load path; gone, failed and Retry; gone stays gone until success | this run | `mockup-html.js:35-54`, `mockup-popup.js:164-190` | html:120, views:438,676,727 |
| 5. 15 second re-check, unavailable state, draft on a gone original | pre-existing, moved to `mockup-html.js` for the request | `mockup-popup.js:194-226` | mockups, views:727 |
| 6. Wide arrangement: order, largest shared scale, 12% floor, 130px slot, gaps, aligned bottoms | this run | `mockup-layout.js:11-84` | layout:8,16,32 |
| 6. Phone arrangement: one row, 78% width, own scales | this run | `mockup-layout.js:59-84` | layout:40,48 |
| 6. Fit is the furthest out; 400% limit; level; 100% on wide only; label sizes constant | this run | `mockup-board.js:18-36,48-49,209-222`, `picture-viewport.js` options | board:47,56,68,539, opening:118 |
| 6. Moving, edge bounds, centering, phone settle, reduced motion | this run | `mockup-board.js:22-36,250-272`, `picture-viewport.js` | board:89,97,198,387,539, opening:200 |
| 6. Selected mark; a pick reveals; press opens; drag is not a press; double click fits | this run | `mockup-board.js:101-172,223-249` | board:269,488,114,539, opening:13 |
| 6. No interaction or comments here; drafts kept | this run | `mockup-board.js:133-136`, `mockup-views.js:172-176` | views:755 |
| 6. Loads within 200px, four at a time; Loading, Retry, gone per tile; no timers; gone from a poll | this run | `mockup-board.js:101-123,173-208` | board:443,461,827,909, opening:13 |
| 6. Resize keeps pictures; entering starts at Fit with the selection in view | this run | `mockup-board.js:37-87` | board:678, opening:118,239 |
| 7. `gallery_built` matching, aliases, newest, ties, `kept_files`, full and compact | this run | `viewer/app/gallery-built.js:4-21`, `viewer/app/chat.js:669,760`, `viewer/app/compact.js:164,234`, `viewer/app/API.md:456` | comparisons, four tests from line 392 |
| 7. From a comparison card: that entry's picture and the card's entries in order; older image cards; archive removal | this run | `thread.js:4744-4754,6041-6050`, `mockup-views.js:136-143` | split:483,496,588,621,647,861, opening:315 |
| 7. Equal labelled halves, built at the mockup's width, top aligned; natural width with no mockup | this run | `mockup-split.js:26-57,73-81`, `mockup-views.css:61-78` | split:32,441,847 |
| 7. Linked zoom, movement, Fit and 100% | this run | `mockup-split.js:45-57` | split:32,277, board:151 |
| 7. Mockup side not interactive; Comment on mockup keeps its text, place and draft | this run | `mockup-views.js:172`, `mockup-popup.js:87-99` | split:32,164,212 |
| 7. Nothing built, no mockup, failed picture with Retry in its own half | this run | `mockup-split.js:58-87`, `mockup-views.js:120-135` | split:164,318,496,884,905 |
| 8. Previews are pictures; press opens as the link does; modified clicks; no extra Tab stop; comment takes presses | this run | `diagram.js:104-121` | views:19, split:573 |
| 8. Comparison and older image card presses; Open Built opens the image popup | this run | `thread.js:4755-4758,6053-6073`, `diagram.js` `legacyPreview` | split:541,573,588, opening:363,422 |
| 8. Theme background, edge and text colours | this run | `thread.css:1073,1081`, `mockup-views.css:2-3` | views:129, split:462 |
| 8. Approve mockups line | this run | `mockup-views.css:4-6`, `thread.css:1105` | views:129 |
| 9. Owners | this run | the files named there; the split's drawing is in `mockup-split.js`, see deviation F | read against the table |
| 10. Frozen sizes and size approvals | this run | `thread.js` 7,695 (was 7,706), `app-mockups.spec.js` 2,879 (was 2,888), no approval added | `code-checks.js` |
| 10. Routers, API, test map, guide | this run | `viewer/AGENTS.md:131,183-195,208`, `viewer/app/API.md:456`, `test-support/test-map.json`, `docs/guide/asides-diagrams-mockups.md:29-69` | test-support and protocol tests |
| 11. Not included | n/a | nothing added; `picture.js` unchanged | diff |

## Check Once Built

| # | Result | Evidence |
|---|---|---|
| 1 | Pass, Chromium and Firefox | html:92 through the real download route, views:546 in the real popup: no outside request, no script, frame stays |
| 2 | Pass | split:422: a really published comparison, its row off the loaded page, opened from the gallery; that exact picture shows |
| 3 | Pass | board:909 on the canvas, views:827 in the popup: a withdrawn screen's held download is dropped; selection and zoom stay |
| 4 | Pass | views:755 for the selected screen; split:496 and 740 for a comparison entry with no mockup |

## Deviations from plan

- **A.** Older image cards (one built picture with a mockup) now keep their place and controls while their mockup loads, and offer Retry after a temporary failure. Section 5 covers only the popup; this was needed so pressing the picture does not misread a mockup still loading.
- **B.** If a new version is picked in Built vs mockup and its first screen has nothing built, the view stays and says "Nothing built to compare yet.", by section 3's "stays while that view is open".
- **C.** In All screens, a selected screen whose drawing failed temporarily still offers its downloads; only a gone or missing one disables them.
- **D.** Browsers always lay a `srcdoc` frame out in standards mode. "Keeps standards or quirks mode" therefore means the doctype is written back exactly. Checked in both browsers. All 340 mockups in this repo have a doctype.
- **E.** On a phone in All screens the 100% button is hidden, but the zoom readout and the 1 key still go to true size.
- **F.** The split view's drawing is in its own file, `mockup-split.js`, called only by `mockup-views.js`, to stay within the size rule.
- **G.** Section 12's `app-mockup-views.spec.js` is split into five spec files for the 1,000 line limit.
- **H.** A comparison opened in the popup is a snapshot. An entry with no built picture shows its reason and no Retry, since there is no address to retry (settled by the lead).
- Worker choices are in PLAN.md's Log.

## Routers

`viewer/AGENTS.md`: rows for the new page files, `app/gallery-built.js`, the new specs and the shared helper; the viewport, popup and `pages/` rows say who now owns what. No other router named a file that moved.

## Validation evidence

T15 at `c50b415d`, whose code is identical to the merge `79d00834e`:

```text
npm --prefix viewer run test:browser -- app-mockup-html.spec.js app-mockup-board.spec.js app-mockup-views.spec.js app-mockup-opening.spec.js app-mockup-split.spec.js app-mockups.spec.js
  1 skipped
  290 passed (3.0m)          exit 0
node test-support/code-checks.js
  warning: skipped pyflakes: pyflakes is not installed
  code checks: passed        exit 0
node test-support/supervised-run.js ... -- node --test test-support/test/*.test.js
  # tests 191  # pass 191  # fail 0
npm --prefix viewer test -- test/protocol-rules.test.js
  # tests 101  # pass 101  # fail 0
```

Earlier runs by the sub-lead, each on that task's code: T14 452 passed, 2 skipped; T12 541 passed, 3 skipped; T13 458 passed, 3 skipped; T8 501 passed, 3 skipped (popup, canvas, split, comment, zoom, chat and download specs). After main was merged: 114 passed, 1 skipped in the split, opening, view and board specs; hub Node tests 5,248 of 5,248 on the second run.

### Full run and later checks

Independent verification, attempt 1, checked `80cb0cf4` and passed with no gaps. The sub-lead then ran the full run on that commit twice.

- Full run (second, `WHEELCHAIR_NO_CACHE=1`, no result reused):

```text
commit 80cb0cf4164f02fbc4335d0bc765a17e0089ef93
suite viewer-browser exit 0 seconds 817
suite viewer-node exit 1 seconds 421
suite machine exit 0 seconds 464
suite test-support exit 1 seconds 58
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 17
suite install exit 0 seconds 36
suite sudo-helper exit 0 seconds 2
suite secret-helper exit 0 seconds 11
suite code-checks exit 0 seconds 26
```

  Browser suite: 2,709 passed, 49 skipped. Hub Node suite: 5,247 of 5,248. Test-support: 190 of 191. Both failures are confirmed on main at the comparison commit `75a90616`, same test and same error:

  - `viewer/test/app-agy-succession.test.js:707` "same-commit status gates the replay of a lost pooled POST", `assert.ok(f.inspects > inspects)` false at line 715. On main, run many times at once, it failed 33 of 144 times with that error. It is a timing fault in the test under load.
  - `test-support/test/test-cache.test.js:423` "cached-run supports external repos ...", `0 !== 1` at line 478. It fails on main every time `WHEELCHAIR_NO_CACHE=1` is set, and passes without it, so the no-cache setting of this run caused it. It passed in the first full run and in the verifier's run.

- First full run, same commit, with the cache. It did not pass and is not the evidence used:

```text
commit 80cb0cf4164f02fbc4335d0bc765a17e0089ef93
suite viewer-browser exit 0 seconds 647
suite viewer-node exit 1 seconds 351
suite machine exit 0 seconds 2
suite test-support exit 0 seconds 96
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 48
```

  One test in `viewer/test/app-native-pilot.test.js` was cancelled (55 of 56 passed; the file took 223 s against about 115 s normally). The runner keeps only the end of a failed file's output, so the test's name is not known. It was not reproduced: the file passed 56 of 56 alone, passed in the second full run, and passed five runs at once on main. So it is not confirmed as a fault on main. This branch does not change that test, the machine service or session code.

Focused checks on later commits: None. The commit after `80cb0cf4` changes only this report and the plan.

## Known gaps / residual risks

- The first hub Node run after merging main had one failure in 5,248, whose name was not kept. The full runs show at least one hub test on main that fails at random under load (above), which may be the same one.
- One test in `app-native-pilot.test.js` was cancelled once in the first full run and is unexplained (above).
- `app-spot-comment.spec.js:109` failed once in Firefox during a long T4 run and passed alone.
- No test asserts any more that focus goes to Open full size after a successful Retry on an older image card. The code still does it (`diagram.js:340`).
- `mockup-split.js:120` has an early return with no visible effect.
- A gone built picture stays shown until its address answers 404 or 410, checked at most every 15 seconds.
- Several withdrawn states of comparison rows cannot be produced by today's server. They are handled defensively and tested with edited data.
- Real pinch is tested in Chromium only; Firefox gives tests no way to send one.
- The look against the agreed files was judged from screenshots, not by an automated comparison.
- PLAN.md's Accepted Risks apply.

## Remediation rounds

None yet.

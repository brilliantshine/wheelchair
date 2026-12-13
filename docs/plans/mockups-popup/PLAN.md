---
slug: mockups-popup
status: verifying
created: 2026-12-11
---

# View and comment on mockups in one popup

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Cover normal interaction and regression scenarios in one change. | user |
| 2 | Confirm the scope in IDEA.md. | The popup is where Collin wants to inspect and comment on mockups. | user |
| 3 | Use the existing Mockups dialog with a full-size viewer inside it. | The dialog already owns version and screen selection, history, and return to chat. | defaulted |
| 4 | Use the same popup for mockups outside the current gallery. | Opening a historical screen or a standalone mockup must still show the exact artifact that was picked. | defaulted |
| 5 | Use ordinary scrolling to move around the mockup. | This gives scrolling a distinct job alongside drag-to-pan and pinch or button zoom. | defaulted |
| 6 | Approve the desktop and phone screens in the frozen set recorded under Log. | Collin approved the exact layout proposal. | user |
| 7 | Use each opener’s existing identity and original-file route. Freeze approval navigation to its proposed order. | Different entry points do not all have a gallery version. | review-round-1 |
| 8 | After placing a mark, keep the draft open and make dragging pan. Move pin returns to placement. | The phone layout already shows Move pin beside an existing draft and says the canvas can be dragged to pan. | review-round-1 |
| 9 | Show HTML and PNG download actions for the selected original in the popup’s Files view. | Existing full-size mockups provide both actions, and the approved layouts already have a Files control. | review-round-1 |

## Spec

### Mockups

| Path | Screen | Size |
|------|--------|------|
| `artifacts/mockup-popup-desktop-dark-v2.html` | Desktop dark, wide mockup at fit | 1440 × 900 |
| `artifacts/mockup-popup-phone-light.html` | Phone light, zoomed with a spot comment | 390 × 844 |

### Opening and selection

- Use one Mockups popup. The header opens the usual gallery selection. Open full size opens the original identified by the calling screen. The popup itself has no Open full size action. Old deep links and direct picture URLs keep working. Legacy picture pages and non-mockup artifact routes retain their current behavior, including scroll-to-zoom on picture pages that have it.

| Opener | Selection and original source |
|--------|-------------------------------|
| Gallery, designer reply, standalone card or mockup file entry | Use the exact mockup artifact or legacy diagram card and its existing HTML and download routes. If the opener carries a gallery version, use that version’s order and open the chosen card. A standalone card or file with no specified set can open as a single screen. |
| Approve mockups question | Pending, settled, and imported read-only questions with an available selected preview expose Open full size. Withdrawn or replaced questions retain their existing preview behavior, including when imported read-only. Identify the set by the question and its frozen ordered members, including explicit-member selections with no gallery version. Use the selected member’s existing original routes. In this context the screen picker and Previous/Next stay inside that order. Close returns to the same question and preview when present. |
| Grouped comparison, Mockup half | Open the bound mockup as a single screen using comparison group ID, entry ID, exact file and declared dimensions. Use the existing comparison mockup and download endpoints and their retry/unavailable behavior. A gallery member with a matching title or path never substitutes for the bound original. |
| Legacy image pair, Mockup half | Open the image card’s embedded mockup as a single screen, using the image card ID, plan-relative artifact or graph reference, and dimensions. Use the same sandboxed source and download construction as the legacy picture page for that half. The Built half retains its picture route. |

- Keep version history accessible when the open view has gallery context. The popup’s Files control reveals HTML and PNG actions for the selected original plus an Open thread files action. Open thread files closes the popup and uses the existing thread panel or phone Files sheet. The popup does not copy the thread file list. Keep the HTML download available if PNG creation fails, and report that failure in the view. Scope actions and availability to the selected original and use its existing authorized routes.
- Closing restores the prior reading position and focus to the invoking control when possible. Opening from the phone Files sheet hides the underlying sheet for the duration of the popup. Closing reopens Files and restores focus to the same entry, with Files Close as the fallback if the entry disappeared. If Files is empty and cannot reopen, focus the thread header’s menu button or the thread heading when that button is unavailable. With a desktop aside open, keep it mounted and inert behind the popup, preserve its draft, and restore focus to the originating chat control when the popup closes.

### Layout, viewing, and comments

- Center the dialog in the usable viewport and let the viewing area take the available space on desktop and phone. Use the app theme for the surrounding surface and preserve the original design colors and dimensions. Keep essential controls reachable at narrow widths, when resizing, and with the phone keyboard open. Exact layout comes from the agreed mockups.
- Render the original sandboxed HTML at its declared dimensions. Support fit, actual size, zoom, and drag-to-pan within the viewer. In the popup, ordinary wheel or trackpad scrolling moves the view along the input axes; pinch and explicit zoom controls zoom. Support touch pan and keyboard zoom, fit, and panning when focus is in the viewer. Browser pinch events over the viewer may zoom the content. Keep wheel scrolling inside the open dialog from moving the thread behind it. Preserve the original HTML route and sandbox. Reuse the current picture viewport and spot-comment logic where they fit, and scope their listeners and cleanup to the active viewer, including screen changes, closing, and reopening. Give the preview and the controls an accessible name and maintain dialog focus and Escape behavior.
- Comment on a spot enters placement. Tap or click places a point, and drag marks an area. A keyboard user can pan the canvas to align the desired spot with a visible center indicator and press a keyboard-accessible Place pin at center control, then type and send. Disable center placement while the indicator is outside the rendered mockup. After placing any mark, the composer stays open and drag pans again on desktop and phone. Move pin returns to placement while keeping the draft and last mark until a replacement is committed. Scrolling, pinch, and desktop Space-drag remain available during placement. Panning, pinch or an interrupted drag never create or replace a mark.
- The mark stays attached to the original pixel coordinates across zoom, pan, and resize. Preserve drafts by exact mockup identity when switching screens or closing and reopening. Keep the draft on send failure. Send the existing comment format naming the correct file and original coordinates, subject to the same thread and artifact availability rules.
- Keep the open viewer, chosen version, scroll and zoom position, and draft stable across normal thread polls. Reset viewport state when choosing a different original. If the selected artifact becomes unavailable, keep the selection identified and the unsent draft intact, show an unavailable state, and disable actions that depend on accessing that artifact.

### Viewing and commenting flow

```mermaid
flowchart TD
  open["Open the selected mockup"] --> viewer["Inspect the original in the popup"]
  viewer --> place["Choose Comment on a spot"]
  place --> draft["Place a mark and write a comment"]
  draft --> inspect["Pan or zoom with the draft open"]
  inspect --> draft
  draft --> move["Choose Move pin to place again"]
  move --> place
  draft --> send["Send the comment"]
  viewer --> back["Close and return to the opener"]
```

### Validation

- Run `npm --prefix viewer run test:browser -- app-mockups.spec.js app-picture-zoom.spec.js app-spot-comment.spec.js app-pictures.spec.js app-chat-stability.spec.js app-screenshot-view.spec.js` for markup, responsive layout, routing, viewport gestures, and spot-comment regression coverage in the configured Chromium and Firefox projects. Cover a mockup larger than the viewing area, both theme families, an older version and a standalone mockup, touch and mouse interactions, sending after zoom and pan, and restoring focus after closing. Cover the exact comparison and frozen approval openers, the mobile Files round trip, HTML and PNG access within the popup, keyboard-only placement through Send, and one-finger panning after placing a phone pin. Simulate a phone keyboard by shrinking and offsetting the visual viewport and dispatching its resize and scroll events while keeping the layout viewport fixed. Verify the focused composer, Send and Cancel can be reached within the visible area.
- Update the mockup instructions in `docs/guide/asides-diagrams-mockups.md` and the matching entry and source references in `docs/guide/README.md` where affected. Update the viewer router if file ownership changes.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Desktop dark at 1440 × 900: Close is 92 px wide versus the approved 82 px, with the corresponding History and Files shift. | Collin selected Accept layout differences on card `0b646428-4529-4440-80f1-4734b28dfcef`. Acceptance covers this measured layout variance. | verification-3 |
| Phone light at 390 × 844: Send comment is 146 px wide versus the approved 130 px, and the pin sits 5 px higher in the same crop. | Collin selected Accept layout differences on the same card. Acceptance covers these measured layout variances. | verification-3 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Delay loading a comparison mockup, then close and reopen on a different original before the response arrives. The late response leaves the new selection, viewport and draft untouched, and shortcuts affect only the open viewer. | 1 |
| 2 | Retract the selected original during a poll with a zoomed view and unsent draft. The original stays identified as unavailable, the draft is retained, and a neighboring mockup never appears under that draft. | 1 |
| 3 | With an unsent desktop aside draft open a mockup from chat, Tab through the popup and press Escape. Focus stays in the popup until it closes, then returns to the opener with the aside draft intact. | 2 |

## Review Rounds

### Round 1 — 2026-12-11

**Lanes:** Intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `aee67f2e6829afc4b611617361bf788cec1b442a`. **Outcome:** unclean.

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Shared wheel handler could alter direct picture and screenshot behavior. | upheld | Specify that scroll-to-pan is for the popup, with legacy picture behavior preserved. |
| Intent | minor | The popup’s own Open full size control needs an explicit disposition. | upheld | Remove the redundant control inside the popup. |
| Intent | minor | The open-aside and Files guards could prevent mockup links from opening. | upheld | Define the modal and focus behavior for both entry points. |
| Mechanics | blocking | Comparison and legacy image pair openers cannot derive gallery identity. | upheld | Specify identity, dimensions, and routes by opener. |
| Mechanics | major | Approval navigation could leave the frozen ordered set. | upheld | Use the question’s frozen set and specify eligible question states. |
| Mechanics | major | One-finger movement with a draft could replace a pin. | upheld | Return to panning after placement and use Move pin to re-enter placement. |
| Mechanics | major | Keyboard-only placement is missing. | upheld | Specify center placement and exercise it through Send. |
| Mechanics | minor | The Files sheet focus target could disappear when it closes. | upheld | Restore the sheet and the same entry, with a fallback. |
| Mechanics | minor | The in-thread route could make HTML and PNG exports unreachable. | upheld | Put both actions in the popup’s Files view for the selected original. |
| Mechanics | minor | The focused test command omits screenshot view coverage. | upheld | Add app-screenshot-view.spec.js. |
| Mechanics | minor | A layout-viewport resize would not test the phone keyboard case. | upheld | Simulate visual-viewport-only shrink and check composer actions. |
| Mechanics | minor | A late comparison response could take over a new viewer. | check-once-built | Check 1. |
| Mechanics | minor | A poll that removes the selected card could substitute another original. | check-once-built | Check 2. |

 — 2026-12-11

**Lanes:** Intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `539f666c433037bbee63001c4d734a17339eb486`. **Outcome:** clean.

**Changed since Round 1:** Source identity and frozen approval sets; Files exports and return focus; popup scrolling, pin placement and keyboard access; unavailable-state behavior and focused test coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Access to thread files from the popup’s Files view is ambiguous. | upheld | Keep the download actions there and use an explicit action to open the existing thread files. |
| Mechanics | minor | Imported read-only and withdrawn states can overlap. | upheld | Make withdrawal and replacement take precedence. |
| Mechanics | minor | An empty Files sheet cannot reopen to take focus. | upheld | Name the thread header fallback. |
| Mechanics | minor | Center placement outside the rendered mockup could snap to an edge. | upheld | Disable placement when the center is outside the original. |
| Mechanics | minor | Focus trapping could conflict with an open desktop aside. | check-once-built | Check 3. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky: Implement approved Mockups dialog, source identity, viewport and comment interactions, regression coverage and guide | Viewer thread/picture/diagram pages, focused browser specs, viewer router and guide source references | Standard · Claude Sonnet 5.5 · xhigh | wc-4d7c0ee02ff3-worker-2 | Spec browser command with standalone picture and screenshot coverage. Check Once Built 1–3 for task acceptance and integrated verification. | done |
| T2 | tricky: Gate popup actions on the availability of the exact original URL | mockup-popup.js and app-picture-zoom.spec.js | Standard · Claude Sonnet 5.5 · medium | wc-4d7c0ee02ff3-worker-3 | Browser picture-zoom and screenshot specs in both browsers | done |
| T3 | tricky: Match both approved layouts and repair narrow and landscape controls and Files handoff | thread.js, thread.css, diagram.js, app-mockups.spec.js and affected guide citations | Standard · Claude Sonnet 5.5 · medium | wc-4d7c0ee02ff3-worker-4 | app-mockups.spec.js plus approved captures and reported probes | done |
| T4 | tricky: Preserve exact-source availability and drafts through 304 polls, reopen and comparison 404 | mockup-popup.js, thread.js, app-picture-zoom.spec.js and picture viewport guide citations | Standard · Claude Sonnet 5.5 · medium | wc-4d7c0ee02ff3-worker-5 | Picture zoom and screenshot specs in Chromium and Firefox, plus deterministic source state probes | done |
| T5 | tricky: Match the version badge and phone composer to the approved layouts | thread.css and app-mockups.spec.js | Standard · Claude Sonnet 5.5 · high | wc-4d7c0ee02ff3-worker-7 | Mockups browser spec in Chromium and Firefox plus both approved layout captures | done |
| T6 | tricky: Preserve Earlier mockup and bound comparison drafts during retraction and restore Space-drag at default focus | mockup-popup.js, thread.js, picture-viewport.js and app-picture-zoom.spec.js | Standard · Claude Sonnet 5.5 · medium | wc-4d7c0ee02ff3-worker-8 | Picture-zoom and screenshot specs in both browsers and targeted Check Once Built 1–3 | done |
| T7 | tricky: Match the approved light primary blue and dark Fit control treatment | thread.css and app-mockups.spec.js | Standard · Claude Sonnet 5.5 · medium | wc-4d7c0ee02ff3-worker-9 | Mockups browser spec in both browsers and exact approved-layout captures | done |
| T8 | tricky: Keep the comparison draft and pin visible when a known-gone source returns 503 on reopen | mockup-popup.js and app-picture-zoom.spec.js | Standard · Claude Sonnet 5.5 · medium | wc-4d7c0ee02ff3-worker-10 | Picture zoom and screenshot browser specs in Chromium and Firefox | done |
| T9 | tricky: Make the legacy gallery deep link reliably focus its heading and correct the guide’s opener and wheel wording | thread.js, app-mockups.spec.js and the pictures entry in the guide | Standard · Claude Sonnet 5.5 · high | wc-4d7c0ee02ff3-worker-12 | Mockups browser spec in Chromium and Firefox, repeated Firefox focus regression, and guide review | done |
| T10 | Update the scroll-anchor fixture to find the selected preview by its existing card identity | app-chat-stability.spec.js | Light · Claude Haiku 5.5 · default | wc-4d7c0ee02ff3-worker-13 | Chat stability browser spec in Chromium and Firefox | done |
| T11 | Tie the comparison fixture response to the current status phase and correct the Files opener in the navigation guide | app-picture-zoom.spec.js, threads.md and the guide index | Light · Claude Haiku 5.5 · default | wc-4d7c0ee02ff3-worker-14 | Picture zoom and screenshot browser specs in Chromium and Firefox, plus guide source checks | done |

## Log

Decision 6 approved question `8bb51cff-1ff3-4f40-b7c5-0cdb33eae38a`, group `ga-b8ac0929-93f0-4d7a-a30d-ece9074a9054`, version `gv-0582ed4c-df13-4c08-a6c3-905a1f316b86`. Frozen screens in order:

| Card | Path | Screen | Size |
|------|------|--------|------|
| `bad4bd14-269f-43fe-87ca-63090ac8bcc7` | `docs/plans/mockups-popup/artifacts/mockup-popup-desktop-dark-v2.html` | Mockups dialog, desktop dark, wide mockup at fit | 1440 × 900 |
| `f7aa757e-75ee-4eca-a7f4-b176eb724183` | `docs/plans/mockups-popup/artifacts/mockup-popup-phone-light.html` | Mockups dialog, phone light, zoomed with spot comment | 390 × 844 |

Ready check, 2026-12-11. The hub and machine returned session state, no planning assignment was live, Claude reported a valid login, and Codex preflight passed.

- 2026-12-11 — T1 attempt 1 needs correction. Review of 8c47b7214 found legacy gallery Open full size drops its viewed version, polling can remove the selected version or close the viewer, unavailable drafts cannot be reopened, PNG failure is not scoped to the selected screen, and both captures differ from approved layout details. The fresh brief keeps the passing work and calls out these deviations. The attempt also committed captures in the report directory, which the retry will keep in scratch for evidence intake.

- 2026-12-11 — T1 attempt 2 acceptance snapshot ran all six focused specs in Chromium and Firefox. All six executions of Check Once Built 1–3 passed. Totals were 451 passed, 2 skipped, and 3 failures reproduced on the comparison commit `5f5ef6a524c7c559560e5d37ced7a71830df3384`: Chromium jump-to-latest could not find `#card-history-239`, and both Firefox stored-reply variants measured `40.4000244140625` px of drift against their `<= 1` assertion. The snapshot still needs to be matched against the worker's final committed files. The layout captures have been reviewed and the remaining fit and spacing corrections sent to the worker.

- 2026-12-11 — Choice: T1, Descriptor lifetime: comparison and image-pair descriptors live in `overlay.screens` while the popup is open; `draftScreens` keeps a card only while an unsent draft exists (`thread.js`).
- 2026-12-11 — Choice: T1, "Gone" is decided only from the loaded page: an absent comparison group or image card is unknown, not gone, so paging never changes venue (`thread.js` `popupGone`).
- 2026-12-11 — Choice: T1, Gone originals draw an empty striped ghost frame, never fetched, only to hold a viewer already on it or a draft (`mockup-popup.js`).
- 2026-12-11 — Choice: T1, Keyboard help stays as screen-reader `aria-describedby` text, with the visible rail line kept to the approved paragraph (`thread.js`, `thread.css`).
- 2026-12-11 — Choice: T1, The toolbar comment button hides while a composer is open; focus goes to Place pin at center or the text, and back to the button on close (`mockup-popup.js`).
- 2026-12-11 — Choice: T1, Phone head title shows the selected screen and the version it first appeared in (matching its `V` chip and info line); for an approval's fixed set it shows only the screen name (`thread.js` `paintTool`).
- 2026-12-11 — Choice: T1, The `short` layout is driven by the visual viewport height under 560px (`thread.js`, `thread.css`).
- 2026-12-11 — Choice: T1, Pin is a 26x32 box anchored at its bottom centre (`thread.css`).
- 2026-12-11 — Choice: T1, An opener naming a card whose version is not known opens that card alone (`thread.js`).
- 2026-12-11 — Choice: T1, A version that leaves the thread leaves the popup on its last heading ("Earlier version") and selection; the history list then shows the remaining versions plus "Earlier mockups" (`thread.js`).
- 2026-12-11 — Choice: T1, Popup Fit inset applies horizontally only (8.5% of canvas width, max 97px, when the canvas is wider than 600px); vertical padding stays 16px (`picture-viewport.js`).
- 2026-12-11 — Choice: T1, Removed the unused `panBy/fit/actual/zoomBy` viewport return methods (`picture-viewport.js`).
- 2026-12-11 — Choice: T1, Carried over from the candidate: single-screen popup for standalone/comparison/image, fixed-set mode for approvals, rail reusing `.mg-list`, `.mo-info` showing the first-appearing version, phone picker replacing Prev/Next, popup allowed over an open desktop aside but refused on a phone with the aside open, scrim per theme, Close `aria-label` "Close", fixed `.spot-box` sticky positioning.
- 2026-12-11 — Choice: T1, Phone-title expectations in three existing tests (`approval group, phone`, `full-size link follows the viewed version, phone`) were updated to the selected-screen title (`app-mockups.spec.js`).
- 2026-12-11 — Choice: T1, Citations remapped once from the merge-base, not from the candidate's double-shifted numbers (`docs/guide/*.md`, `viewer/AGENTS.md`).
- 2026-12-11 — T1 accepted (band: self): merged the exact reported product and test commit `b2b4923e091b4427dfa4058b903ab2697a6b084b`. The independently rerun focused suite was 454 passed, 2 skipped on byte-matching product files. All 10 directly affected cases passed after the final added shared-composer assertion, including the Firefox legacy-focus case named in the worker report. Both approved capture sizes were compared. Comparison checkpoint acknowledged.

- 2026-12-11 — Independent verification 1 passed Check Once Built rows 1–3 in both browsers and found seven gaps on `51a5465c1363c5bd5b75611bcc59e405848e1d81`. Remediation is recorded in REMEDIATION-1.md. T2 and T3 remain pending after repeated hub-unavailable session starts. The Full verification gate remains open.

- 2026-12-11 — Resumed after the roster recovered. The same two remediation launch IDs were reused. A subsequent roster read and a serialized retry again returned hub unavailable. No remediation attempt was charged and no Full run was started.

- 2026-12-12 — After deployment of the repair admission and verifier recovery changes, accepted launch receipts for T2 and T3 matched their roster entries and separate worktrees. The original verifier's exact round and attempt reconciled with custody preserved and no missing sources, followed by an exact confirmed stop. The original completion remains unresolved in that historical round. Full verification stays open for the repaired head.
- 2026-12-12 — Choice: T2, route availability: the popup probes with GET and cancels the body, checking the open original at most every 15 seconds. An unknown answer preserves the previous route state and a confirmed success clears a route outage.
- 2026-12-12 — Choice: T2, placed canvas hint: the approved wording is shared by desktop and phone placed states.
- 2026-12-12 — T2 accepted (band: self): merged `3baed9628d7d970ee89ffd310ed2c442e780c11d`. Independent picture-zoom and screenshot specs passed with 97 passes and one existing skip. The worker's exact result was accepted and empty evidence intake was confirmed. The checkout is retained for the comparison checkpoint.
- 2026-12-12 — Choice: T3, phone heading: use the screen name up to the first comma for the one-line heading and keep the full name in the picker, tooltip and dialog name.
- 2026-12-12 — Choice: T3, button theme: reuse the light theme's deep-blue and white primary colors and the configured accent in other themes.
- 2026-12-12 — Choice: T3, viewport controls: wrap the toolbar and hide the size line below 1100px. Fit an offset or shrunken visual viewport, including pinch zoom, and use compact spacing under 560px visual height.
- 2026-12-12 — Choice: T3, Files focus: temporarily open the desktop Files column without saving a new preference. Closing after the phone-to-desktop resize focuses the visible entry or thread header.
- 2026-12-12 — Choice: T3, placed composer: use the shorter placement status at every popup width, for both pins and areas.
- 2026-12-12 — Choice: T3, fixture visuals and citations: use the sample's border-box dimensions and reference font. Remap the three changed source files' guide citations from the worker's exact fork base.
- 2026-12-12 — T3 accepted (band: self): merged `f7878810b318578eb259dea71b775f9794413902`. Independent Mockups browser tests passed 224 cases on identical product files. The final Files-toggle assertion passed separately in both browsers. The exact result was accepted. The comparison service marked both worker screenshot entries unavailable, so the source captures and worker checkout are retained and the fresh verifier will capture both layouts at the repaired head.
- 2026-12-12 — Verification 2 found seven remaining gaps on `e7e7648ac67d32b0c6f32aca1ee891728e0e6aea`. Both browsers passed Check Once Built 1–3 and the narrow, landscape and Files checks. T4 and T5 cover the remaining findings in REMEDIATION-2.md. Full verification stays open.
- 2026-12-12 — T5 first attempt repaired the badge and removed the empty error footprint. Review found the Send label still fits on one line at 390 px, and its test checks only font size and position. The verifier observed two lines in the reference with the same Inter font. A fresh Standard worker at high effort will carry the accepted parts forward and assert two rendered text lines in both browsers.
- 2026-12-12 — T5 replacement admission initially refused the malformed task row. Restoring the ownership column made the exact retry eligible. Its receipt and roster match worker 7 on the stopped predecessor's checkout, pinned to that worker's last commit.
- 2026-12-12 — Choice: T4, availability updates: use a timer owned by the active popup. Keep confirmed gone status by exact route for the life of the thread page. Resolve an existing draft through the popup's draft callback.
- 2026-12-12 — Choice: T4, regression probes: exercise real conditional chat polls for 304 and synchronize the route state recovery test on exact responses. The test distinguishes expected gallery repaint from other chat mutation.
- 2026-12-12 — T4 accepted (band: self): merged `a8220d054fde11fafe2102d87b4f13522613023a` after the independent picture zoom and screenshot specs passed 101 cases with one existing skip. The exact result and empty evidence intake were accepted.
- 2026-12-12 — The verification 2 same-slot rerun found three more functional gaps on the same checked commit and refined the two layout findings. T6 covers the new functional cases. T7 follows T5 to cover the approved Fit and primary-color treatments. The remediated head has not had a fresh independent verdict.
- 2026-12-12 — Verification 2's same-slot recovery produced an exact accepted FAIL receipt. Both comparison captures were ready, checkpointed and published. The recovered verifier is stopped. The new repaired head will use a fresh round.
- 2026-12-12 — Choice: T5, rail and phone: distinguish version badges from the selected-row label. Use 3 px vertical and 24 px inline Send padding between 360 and 599 px to wrap the label at 390 px without reducing its hit height. Narrower layouts retain their existing padding.
- 2026-12-12 — T5 accepted (band: self): merged `24f26c67c8275327ecc227852b61bc36de92a037` after the independent Mockups suite passed all 224 cases in Chromium and Firefox. The exact receipt has both approved-layout capture entries ready. The worker checkout is retained for the comparison checkpoint.
- 2026-12-12 — Choice: T6, retracted earlier original: keep a dropped selection while it remains selected in the same set. Picking another screen drops the unavailable selection.
- 2026-12-12 — Choice: T6, bound comparison recheck: use the same authorized route and cancel the response body for a displayed original. A returning ghost reads HTML after confirmed success. A displayed iframe stays in place during recovery.
- 2026-12-12 — Choice: T6, Space handling: track whether Space was used to drag so a plain press on a placement button still activates it. The browser fixture allows real conditional polls and forces a changed reply only for the metadata-race assertion.
- 2026-12-12 — T6 accepted (band: self): merged `8e22f26c019ab9c62c41959eab3f3449370d63a0`. The independent picture zoom and screenshot specs passed 113 cases with one existing skip. Check Once Built passed all six executions. The exact result and empty evidence intake were accepted.
- 2026-12-12 — Choice: T7, themed controls: use accent text alone for the selected zoom in the default dark popup, including actual size when selected. Apply the approved default light primary fill only at rest and keep the app's existing hover treatment.
- 2026-12-12 — T7 accepted (band: self): merged `2a8334506f7c991114bcc769c1055a1c9d2d1630`. The worker's exact Mockups suite had 224 passes. The independent run on identical product files passed 222 cases and caught the obsolete Fit-fill inequality in the two layout executions. The corrected final layout tests passed all four executions in Chromium and Firefox. Both exact result capture entries are ready.
- 2026-12-12 — Verification 3 returned FAIL on `2a3b31f2779f0bb75c2f37548d46779ecb435869`. The desktop and phone layout gaps remain after two remediation attempts. Other outstanding findings are the exact comparison draft on 503 reopen, the focused Firefox legacy-card heading failure and the picture guide wording. Escalation is pending. Full verification remains open.
- Collin accepted the measured desktop and phone layout variances on card `0b646428-4529-4440-80f1-4734b28dfcef`. The comparison draft, legacy Firefox focus and guide findings remain required. T8 and T9 repair those findings under Full verification.
- Choice: T8, comparison identity and retry: remember confirmed absence by the draft identity and authorized source route. Reopen a known-gone draft in its read-only composer and preserve the Retry behavior when no draft exists. The regression synchronizes on real exact-route requests.
- T8 accepted (band: self): merged `b6e0521998dd460718723688a189d37291aafec4` after the independent picture-zoom and screenshot run passed 115 cases with one existing skip. Exact result acceptance and empty evidence intake were confirmed.
- Verification 3 recovery confirmed the original attempt's exact stop after custody. The same-slot recovery returned a durable FAIL result on the same frozen revision, and both comparison captures were published. The original report and capture copies remain preserved.
- 2026-12-12 — T9 review (band: self): The worker’s result at `62c33be96` restored focus after arbitrary programmatic blur on every chat deep link. Its regression replays that blur. The deterministic held-load probe reproduced the actual Firefox failure and confirmed that removing duplicate preview fragment IDs fixes it. The next attempt receives that tested change and bounded validation.
- 2026-12-12 — T9 dispatched to the same builder family at Standard high with the deterministic focus patch and a bounded validation brief. The exact launch receipt agreed with the Full roster and clean fork at `7a1b0d796`.
- 2026-12-12 — Choice: T9, regression cleanup. The worker clears network routes after each case in the fallback test group.
- 2026-12-12 — Choice: T9, regression validation. The worker ran three Firefox repeats and restored the competing IDs once to confirm the failure.
- 2026-12-12 — T9 accepted (band: self): merged `3e8762ca139589c8018e12dd6c0f7dd7dbd2774e`. The 224-test suite passed on identical product files. The worker’s exact suite also passed 224 cases. Both fallback tests passed independently in Chromium and Firefox, and the exact regression passed three independent Firefox repeats. Exact result acceptance and empty evidence intake were confirmed.
- 2026-12-12 — Verification 4 scoped the first failure in the repaired head to the chat scroll-anchor test’s obsolete fragment ID. Both browsers passed the independently probed selector using existing preview card data. T10 updates that fixture and keeps the scroll assertion intact.
- 2026-12-12 — T10 dispatched on a clean worktree at `7f7a670e6`. The launch receipt agreed with the Full roster. The original pass 4 attempt had no exact completion binding. Custody reported zero missing sources, all captures were copied and hashed, and the exact stop was confirmed before the same-slot recovery.
- 2026-12-12 — T10 accepted (band: scout): merged `f1c69a44fd1f842a73553339f7564a5c6591c83d`. The diff matches the prescribed preview selector and preserves the underlying assertions. There were no choices beyond the brief. The independent Chat Stability suite passed all 66 cases in Chromium and Firefox, and empty evidence intake was confirmed.
- 2026-12-12 — The frozen pass 4 recovery additionally found a delayed response from the previous comparison fixture phase and stale Files opener wording in the thread navigation guide. T11 takes the independently probed response filter and the guide correction.
- 2026-12-12 — T11 dispatched with the two prescribed patches. Its exact receipt agreed with the worker attempt and worktree in the Full roster.
- 2026-12-12 — T11 accepted (band: scout): merged `1a724301bbf4e87025c87449c2c89a64f2076723`. The diff matches the two prescribed patches. No product changes or decisions beyond those patches. The independent picture-zoom and screenshot specs returned 115 passed and one existing skip. The worker left its browser log at the requested receipt path. Exact result acceptance and empty evidence intake were confirmed separately.
- 2026-12-12 — Verification 5 passed on `e41cb9c5b155b608f614f927ec96091129a52d56` with 488 focused browser passes and two existing skips. Exact result `17e8eb3b-07ec-43c2-8faf-0af990ad3357` and both approved-layout captures were accepted and published. The exact full runner met coverage: seven suites exited zero, and both remaining failures reproduced with the same test and error on the comparison commit. See COMPLETION.md for the full summary.

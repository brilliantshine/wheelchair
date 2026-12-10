# R1-2 and R1-5 — Comparison renderer

`viewer/pages/thread.js` checks the exact same-origin Mockup media response before mounting its sandboxed iframe. A 404 is terminal, a temporary failure offers Retry, and late responses cannot change a detached pane; successful retry remounts only that pane. `viewer/pages/thread.css` lets the desktop comparison row use the chat's side padding, capped at 812px. `viewer/test/app-mockups.spec.js` covers 503 recovery, 404, stale selection, desktop width, phone and narrow geometry across both browsers.

## Visual review

- Phone 390 × 844: `/tmp/wc-1000/db98eb30ba8a/wc-scratch-rir5EI/shots/comparison-390.png`; approved v3 member `f439074e-a26c-4bab-b80b-5e1a5a95c106`, `docs/plans/mockup-replies/artifacts/mockup-compare-phone-v3.html`, reference render `/tmp/wc-comparison-T4-3k6B2P/approved-390.png`.
- Desktop 1440 × 900: `/tmp/wc-1000/db98eb30ba8a/wc-scratch-rir5EI/shots/comparison-1440.png`; approved v3 member `d73f8d10-fc22-4192-9365-36c4434523ad`, `docs/plans/mockup-replies/artifacts/mockup-compare-desktop-v3.html`, reference render `/tmp/wc-comparison-T4-3k6B2P/approved-1440.png`.

Both captures show Thread selected, adjacent panes and the list below; the desktop card is about 810px in the live shell. The live shell has a Files sidebar on desktop and additional thread metadata on phone; its existing separate Built and Mockup actions and keyboard focus outline also differ from the reference. The embedded phone artwork clips its miniature header in both captures.

## Choices

- `viewer/pages/thread.css`: center the comparison row into the existing desktop chat padding, capped at 812px, to fit the reference within the live shell.
- `viewer/pages/thread.js`: treat non-404 HTTP failures as retryable and a confirmed 404 as terminal.

## Validation

The first browser run exited 1: 297 passed, one skipped and both browser instances of the new desktop assertion failed because `boxOf` returns edges rather than a width property. Corrected the assertion before the rerun. Full first-run output: `/tmp/wc-1000/db98eb30ba8a/wc-scratch-rir5EI/browser.log`; failure extract: `/tmp/wc-1000/db98eb30ba8a/wc-scratch-rir5EI/browser-failures.log`.

### First scoped browser run

```text
exit 1
  ✓  273 [firefox] › test/app-mockups.spec.js:1294:3 › full fallback targets on the real server › a legacy card reused by a later reply keeps its legacy home (763ms)
  ✓  274 [firefox] › test/app-mockups.spec.js:1310:3 › full fallback targets on the real server › a reply to a carried historical message links to its history row (731ms)
  ✓  272 [firefox] › test/app-spot-comment.spec.js:442:3 › R9 tall thread mockup low tap remains uncovered (2.1s)
  ✓  276 [firefox] › test/app-spot-comment.spec.js:442:3 › R9 tall picture mockup low tap remains uncovered (805ms)
  ✓  275 [firefox] › test/app-mockups.spec.js:1346:5 › whole screen in the stage, phone › reply, overlay and approval stages show the entire screen with its bottom navigation (1.1s)
  ✓  277 [firefox] › test/app-spot-comment.spec.js:451:1 › R9 newest short thread mockup can scroll completely above the box (740ms)
  ✓  278 [firefox] › test/app-mockups.spec.js:1346:5 › whole screen in the stage, desktop › reply, overlay and approval stages show the entire screen with its bottom navigation (1.3s)
  ✓  279 [firefox] › test/app-spot-comment.spec.js:483:1 › an artifact mockup card sends its artifacts/ path from the thread and from the picture page (1.1s)
  ✓  280 [firefox] › test/app-mockups.spec.js:1377:5 › full-size link follows the viewed version, phone › two versions sharing their first screen: switching to the earlier one updates the link in place and Back returns there (1.4s)
  ✓  281 [firefox] › test/app-spot-comment.spec.js:498:1 › an image card with mockup.artifact draws from artifacts/ and names it in comments, on both pages (1.3s)
  ✓  282 [firefox] › test/app-mockups.spec.js:1377:5 › full-size link follows the viewed version, desktop › two versions sharing their first screen: switching to the earlier one updates the link in place and Back returns there (1.5s)
  ✓  284 [firefox] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (776ms)
  ✓  283 [firefox] › test/app-spot-comment.spec.js:527:3 › a legacy diagram mockup card uses artifacts/ live, in spot comments and after archive (3.4s)
  ✓  285 [firefox] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (2.1s)
  ✓  287 [firefox] › test/app-mockups.spec.js:1492:5 › comparison row fixture › selected comparison and below-list geometry at 390px (916ms)
  ✘  288 [firefox] › test/app-mockups.spec.js:1492:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (857ms)
(node:1540324) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  286 [firefox] › test/app-spot-comment.spec.js:527:3 › a legacy image card with mockup.graph uses artifacts/ live, in spot comments and after archive (3.2s)
  ✓  290 [firefox] › test/app-spot-comment.spec.js:596:38 › inline rectangle sends normalized pixels forward (922ms)
  ✓  291 [firefox] › test/app-spot-comment.spec.js:596:38 › inline rectangle sends normalized pixels reverse (983ms)
  ✓  289 [firefox] › test/app-mockups.spec.js:1492:5 › comparison row fixture › selected comparison and below-list geometry at 320px (2.0s)
  ✓  292 [firefox] › test/app-spot-comment.spec.js:607:1 › inline drag clamps edges and switching selection preserves the draft (1.2s)
  ✓  293 [firefox] › test/app-mockups.spec.js:1536:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (825ms)
  ✓  295 [firefox] › test/app-mockups.spec.js:1548:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (1.8s)
  ✓  294 [firefox] › test/app-spot-comment.spec.js:622:1 › threshold, release without move, and return to start (2.7s)
  ✓  296 [firefox] › test/app-spot-comment.spec.js:646:1 › card redraw cancels an active drag and keeps the committed draft (3.8s)
  ✓  297 [firefox] › test/app-spot-comment.spec.js:658:1 › picture page sends a rectangle comment (915ms)
  -  298 [firefox] › test/app-spot-comment.spec.js:670:3 › inline phone touch › tap selects and touch drag scrolls without replacing it
  ✓  299 [firefox] › test/app-spot-comment.spec.js:687:1 › comparison mockup uses its exact file, entry and authorized media route (897ms)
  ✓  300 [firefox] › test/app-spot-comment.spec.js:710:1 › comparison repeated mockup entries retain exact routes and send full-size point and rectangle (1.4s)


  1) [chromium] › test/app-mockups.spec.js:1492:5 › comparison row fixture › selected comparison and below-list geometry at 1440px 

    Error: expect(received).toBeGreaterThan(expected)

    Matcher error: received value must be a number or bigint

    Received has value: undefined

      1510 |       else expect(Math.abs(second.top - first.top)).toBeLessThan(1);
      1511 |       expect(list.top).toBeGreaterThanOrEqual(Math.max(first.bottom, second.bottom));
    > 1512 |       if (width === 1440) expect((await boxOf(group)).width).toBeGreaterThan(800);
           |                                                              ^
      1513 |       await expect(group.getByRole('link', { name: /Open full size.*Built/ })).toHaveAttribute('href', /comparison=group&entry=e1&view=image$/);
      1514 |       await expect(group.getByRole('link', { name: /Open full size.*Mockup/ })).toHaveAttribute('href', /comparison=group&entry=e1&view=mockup$/);
      1515 |       const iframe = group.locator('iframe');
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-d1ba1ff177aa-w49/viewer/test/app-mockups.spec.js:1512:62

    Error Context: test-results/app-mockups-comparison-row-70a40-low-list-geometry-at-1440px-chromium/error-context.md

    Error Context: test-results/app-mockups-comparison-row-70a40-low-list-geometry-at-1440px-chromium/error-context.md

  2) [firefox] › test/app-mockups.spec.js:1492:5 › comparison row fixture › selected comparison and below-list geometry at 1440px 

    Error: expect(received).toBeGreaterThan(expected)

    Matcher error: received value must be a number or bigint

    Received has value: undefined

      1510 |     await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      1511 |     await started;
    > 1512 |     await group.getByRole('button', { name: /Thread/ }).click();
           |                                                              ^
      1513 |     await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
      1514 |     const response = page.waitForResponse(r => r.url().includes('/comparison/group/e0/mockup') && r.status() === 503);
      1515 |     release();
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-d1ba1ff177aa-w49/viewer/test/app-mockups.spec.js:1512:62

    Error Context: test-results/app-mockups-comparison-row-70a40-low-list-geometry-at-1440px-firefox/error-context.md

    Error Context: test-results/app-mockups-comparison-row-70a40-low-list-geometry-at-1440px-firefox/error-context.md

  2 failed
    [chromium] › test/app-mockups.spec.js:1492:5 › comparison row fixture › selected comparison and below-list geometry at 1440px 
    [firefox] › test/app-mockups.spec.js:1492:5 › comparison row fixture › selected comparison and below-list geometry at 1440px 
  1 skipped
  297 passed (4.1m)

```

### `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-chat-stability.spec.js test/app-spot-comment.spec.js` (rerun)

```text
exit 0
  ✓  227 [firefox] › test/app-mockups.spec.js:877:5 › twelve screens, desktop › one preview, a bounded list that scrolls inside itself, and a selection that survives polls and paging (3.2s)
  ✓  230 [firefox] › test/app-mockups.spec.js:950:3 › twelve screens, desktop reference › all twelve names, a 398px preview and both actions are visible together above the composer (1.3s)
  ✓  229 [firefox] › test/app-screenshot-view.spec.js:34:1 › a screenshot loading in place updates the jump-to-latest button (1.9s)
  ✓  231 [firefox] › test/app-mockups.spec.js:970:3 › keyboard › Tab, Shift+Tab, Enter and Space move through a group; Escape closes the overlay and traps focus inside it (1.6s)
  ✓  232 [firefox] › test/app-screenshot-view.spec.js:61:1 › a tall screenshot can bury a decision earlier in the thread (1.1s)
  ✓  233 [firefox] › test/app-mockups.spec.js:998:3 › keyboard › a reply that changes only the set opens the version in the overlay and returns focus to its own button (1.2s)
  ✓  234 [firefox] › test/app-screenshot-view.spec.js:78:1 › a 1200px image opens fitted and can be shown at 100% (1.2s)
  ✓  236 [firefox] › test/app-screenshot-view.spec.js:99:1 › a file removed on archive shows the removal text (817ms)
  ✓  237 [firefox] › test/app-screenshot-view.spec.js:107:1 › an exact comparison built target opens its image and returns to the entry (880ms)
  ✓  235 [firefox] › test/app-mockups.spec.js:1026:5 › spot comments from group previews, phone › a point and a rectangle name the exact file and size; the same screen in the overlay keeps its own draft (2.2s)
  ✓  238 [firefox] › test/app-screenshot-view.spec.js:120:1 › an unavailable comparison half explains its state (770ms)
  ✓  239 [firefox] › test/app-mockups.spec.js:1026:5 › spot comments from group previews, desktop › a point and a rectangle name the exact file and size; the same screen in the overlay keeps its own draft (2.2s)
  ✓  240 [firefox] › test/app-screenshot-view.spec.js:132:1 › comparison temporary half retries through its exact compact target (2.8s)
  ✓  241 [firefox] › test/app-mockups.spec.js:1079:3 › unavailable screens and warnings › a retracted screen is named as unavailable while the others stay selectable, in the group and the overlay (1.6s)
  ✓  242 [firefox] › test/app-screenshot-view.spec.js:150:1 › comparison ignores a compact target for another entry (1.0s)
  ✓  244 [firefox] › test/app-screenshot-view.spec.js:162:1 › comparison does not open a retracted built card embedded in the target (1.1s)
  ✓  243 [firefox] › test/app-mockups.spec.js:1101:3 › unavailable screens and warnings › with no gallery at all the overlay cannot open and an old standalone mockup still shows as Earlier mockups (2.8s)
  ✓  245 [firefox] › test/app-spot-comment.spec.js:55:1 › a tap on a scaled mockup sends the exact message with rounded coordinates (1.3s)
  ✓  247 [firefox] › test/app-spot-comment.spec.js:79:1 › taps at the far corner are clamped to the mockup edge (1.3s)
  ✓  246 [firefox] › test/app-mockups.spec.js:1125:5 › approval group, phone › shows the exact selected set once, selects only inside it and presses through the question (1.7s)
  ✓  249 [firefox] › test/app-mockups.spec.js:1167:5 › approval group, phone › an imported approval shows its public state and agreed version, not the synthesized answered flag (1.2s)
  ✓  250 [firefox] › test/app-mockups.spec.js:1179:5 › approval group, phone › an imported former question is read-only (950ms)
  ✓  248 [firefox] › test/app-spot-comment.spec.js:99:1 › the button is hidden but keeps its space when the thread is archived or has no live lead (3.5s)
  ✓  252 [firefox] › test/app-spot-comment.spec.js:118:1 › a failed send keeps the pin and text and says why; Send again works (1.1s)
  ✓  253 [firefox] › test/app-spot-comment.spec.js:141:1 › a draft is disabled while sending (1.0s)
  ✓  251 [firefox] › test/app-mockups.spec.js:1189:5 › approval group, phone › a settled, withdrawn or imported question keeps its set readable and its controls off (3.3s)
  ✓  254 [firefox] › test/app-spot-comment.spec.js:157:1 › a spot comment clears as soon as the hub accepts it, even while the chat refresh is slow (1.0s)
  ✓  255 [firefox] › test/app-mockups.spec.js:1125:5 › approval group, desktop › shows the exact selected set once, selects only inside it and presses through the question (1.3s)
  ✓  257 [firefox] › test/app-mockups.spec.js:1167:5 › approval group, desktop › an imported approval shows its public state and agreed version, not the synthesized answered flag (1.1s)
  ✓  258 [firefox] › test/app-mockups.spec.js:1179:5 › approval group, desktop › an imported former question is read-only (865ms)
  ✓  256 [firefox] › test/app-spot-comment.spec.js:176:1 › an open draft survives a poll that replaces its card node (3.0s)
  ✓  260 [firefox] › test/app-spot-comment.spec.js:194:1 › Cancel removes the layer, pin and box and forgets the draft (2.0s)
  ✓  259 [firefox] › test/app-mockups.spec.js:1189:5 › approval group, desktop › a settled, withdrawn or imported question keeps its set readable and its controls off (3.4s)
  ✓  261 [firefox] › test/app-spot-comment.spec.js:210:1 › the image card Mockup half has the button too (984ms)
  ✓  263 [firefox] › test/app-spot-comment.spec.js:257:1 › a tall thread mockup keeps the pin and comment controls visible without scrolling (968ms)
  ✓  264 [firefox] › test/app-spot-comment.spec.js:282:1 › a tall picture mockup keeps the pin and comment controls visible without scrolling (708ms)
  ✓  265 [firefox] › test/app-spot-comment.spec.js:305:1 › on the picture page, a tap on the right of a wide mockup keeps the pin in view (1.1s)
  ✓  262 [firefox] › test/app-mockups.spec.js:1221:5 › Check once built on the real chat, phone › the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus (3.8s)
  ✓  266 [firefox] › test/app-spot-comment.spec.js:340:1 › the picture page sends the same format and shows Sent to the thread (1.1s)
  ✓  268 [firefox] › test/app-spot-comment.spec.js:362:1 › the picture page refuses with the failed condition and keeps the draft (1.1s)
  ✓  269 [firefox] › test/app-spot-comment.spec.js:384:1 › the picture page says why at load when the lead is not running (599ms)
  ✓  267 [firefox] › test/app-mockups.spec.js:1221:5 › Check once built on the real chat, desktop › the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus (3.9s)
  ✓  270 [firefox] › test/app-spot-comment.spec.js:392:1 › a hand-off starting hides the button in place without redrawing the mockup (3.0s)
  ✓  271 [firefox] › test/app-mockups.spec.js:1257:3 › overlay provenance and history returns › a reused screen opened from an older version returns to that version, not the current one (1.4s)
  ✓  272 [firefox] › test/app-spot-comment.spec.js:433:1 › R9 newest short thread mockup low tap remains uncovered (974ms)
  ✓  273 [firefox] › test/app-mockups.spec.js:1273:3 › overlay provenance and history returns › a removed and reintroduced screen is labelled with its introducing version and marked changed (947ms)
  ✓  275 [firefox] › test/app-mockups.spec.js:1294:3 › full fallback targets on the real server › a legacy card reused by a later reply keeps its legacy home (918ms)
  ✓  276 [firefox] › test/app-mockups.spec.js:1310:3 › full fallback targets on the real server › a reply to a carried historical message links to its history row (816ms)
  ✓  274 [firefox] › test/app-spot-comment.spec.js:442:3 › R9 tall thread mockup low tap remains uncovered (2.5s)
  ✓  277 [firefox] › test/app-mockups.spec.js:1346:5 › whole screen in the stage, phone › reply, overlay and approval stages show the entire screen with its bottom navigation (1.3s)
  ✓  278 [firefox] › test/app-spot-comment.spec.js:442:3 › R9 tall picture mockup low tap remains uncovered (831ms)
  ✓  280 [firefox] › test/app-spot-comment.spec.js:451:1 › R9 newest short thread mockup can scroll completely above the box (866ms)
  ✓  279 [firefox] › test/app-mockups.spec.js:1346:5 › whole screen in the stage, desktop › reply, overlay and approval stages show the entire screen with its bottom navigation (1.4s)
  ✓  281 [firefox] › test/app-spot-comment.spec.js:483:1 › an artifact mockup card sends its artifacts/ path from the thread and from the picture page (1.3s)
  ✓  282 [firefox] › test/app-mockups.spec.js:1377:5 › full-size link follows the viewed version, phone › two versions sharing their first screen: switching to the earlier one updates the link in place and Back returns there (1.7s)
  ✓  283 [firefox] › test/app-spot-comment.spec.js:498:1 › an image card with mockup.artifact draws from artifacts/ and names it in comments, on both pages (1.4s)
  ✓  284 [firefox] › test/app-mockups.spec.js:1377:5 › full-size link follows the viewed version, desktop › two versions sharing their first screen: switching to the earlier one updates the link in place and Back returns there (1.6s)
  ✓  286 [firefox] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (800ms)
  ✓  285 [firefox] › test/app-spot-comment.spec.js:527:3 › a legacy diagram mockup card uses artifacts/ live, in spot comments and after archive (3.3s)
  ✓  287 [firefox] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (2.6s)
  ✓  289 [firefox] › test/app-mockups.spec.js:1491:3 › comparison row fixture › comparison treats a missing Mockup as terminal (749ms)
  ✓  290 [firefox] › test/app-mockups.spec.js:1500:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (818ms)
  ✓  288 [firefox] › test/app-spot-comment.spec.js:527:3 › a legacy image card with mockup.graph uses artifacts/ live, in spot comments and after archive (3.4s)
  ✓  291 [firefox] › test/app-mockups.spec.js:1523:5 › comparison row fixture › selected comparison and below-list geometry at 390px (899ms)
  ✓  292 [firefox] › test/app-spot-comment.spec.js:596:38 › inline rectangle sends normalized pixels forward (1.0s)
  ✓  293 [firefox] › test/app-mockups.spec.js:1523:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (1.0s)
  ✓  294 [firefox] › test/app-spot-comment.spec.js:596:38 › inline rectangle sends normalized pixels reverse (1.0s)
  ✓  295 [firefox] › test/app-mockups.spec.js:1523:5 › comparison row fixture › selected comparison and below-list geometry at 320px (1.2s)
  ✓  296 [firefox] › test/app-spot-comment.spec.js:607:1 › inline drag clamps edges and switching selection preserves the draft (1.1s)
  ✓  297 [firefox] › test/app-mockups.spec.js:1567:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (776ms)
  ✓  299 [firefox] › test/app-mockups.spec.js:1579:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (1.6s)
  ✓  298 [firefox] › test/app-spot-comment.spec.js:622:1 › threshold, release without move, and return to start (2.3s)
  ✓  300 [firefox] › test/app-spot-comment.spec.js:646:1 › card redraw cancels an active drag and keeps the committed draft (3.8s)
  ✓  301 [firefox] › test/app-spot-comment.spec.js:658:1 › picture page sends a rectangle comment (948ms)
  -  302 [firefox] › test/app-spot-comment.spec.js:670:3 › inline phone touch › tap selects and touch drag scrolls without replacing it
  ✓  303 [firefox] › test/app-spot-comment.spec.js:687:1 › comparison mockup uses its exact file, entry and authorized media route (933ms)
  ✓  304 [firefox] › test/app-spot-comment.spec.js:710:1 › comparison repeated mockup entries retain exact routes and send full-size point and rectangle (1.4s)

  1 skipped
  303 passed (4.3m)

```

### `git diff --check`

```text
exit 0
```

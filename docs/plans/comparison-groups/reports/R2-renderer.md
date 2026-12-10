# R2 renderer — blocked

The browser gate failed twice; stopped per brief. The second run failed only the new retry fixture in both browsers: `isChatPoll` excludes the `row` query used by the picture page, so the stub never supplies its target. The first run failed four stale iframe `src` assertions; the fixtures now check the exact request and embedded body. The off-page mount identity regression passed in both runs and browsers.

Changes: `viewer/app/routes.js` supplies the sanitized inline representation for the authorized exact comparison GET; `viewer/pages/diagram.js` shares its fetch and mounts srcdoc; `viewer/pages/thread.js` uses the fetched body and shared available signature; `viewer/pages/picture.js` retries the exact read; `viewer/server.js` permits data fonts for inherited srcdoc CSP; `viewer/test/app-spot-comment.spec.js` checks exact requests and content; `viewer/test/app-screenshot-view.spec.js` adds the currently failing retry fixture.

The allowed data CSS/images/fonts and sanitizer behavior have not been validated against a real comparison response in both browsers. A screenshot was not captured. Further validation and repair are needed before claiming completion. Guide citations are assigned separately by the remediation plan.

## Choices

- `viewer/app/routes.js`: use `X-Wheelchair-Inline: 1` to select the representation after normal route authorization.
- `viewer/server.js`: add `data:` to the app page font CSP so srcdoc inherits the existing preview font allowance.

## Validation

`npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-chat-stability.spec.js test/app-screenshot-view.spec.js test/app-spot-comment.spec.js --grep 'comparison'` (first run): exit 1

```text
           - unexpected value "null"


      721 |   for (const entry of ['entry1', 'entry2']) {
      722 |     await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&comparison=group1&entry=${entry}&view=mockup`);
    > 723 |     await expect(page.locator('#picture iframe')).toHaveAttribute('src', `/wheelchair/api/threads/${made.id}/comparison/group1/${entry}/mockup`);
          |                                                   ^
      724 |     await expect(page.locator('#back')).toHaveAttribute('href', `/wheelchair/app/thread?id=${made.id}#row-comparison%3Agroup1%3A${entry}`);
      725 |     await page.getByRole('button', { name: 'Comment on a spot' }).click(); await waitForPictureLayout(page);
      726 |     if (entry === 'entry1') {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-d1ba1ff177aa-w54/viewer/test/app-spot-comment.spec.js:723:51

    Error Context: test-results/app-spot-comment-compariso-e6249-ll-size-point-and-rectangle-chromium/error-context.md

    Error Context: test-results/app-spot-comment-compariso-e6249-ll-size-point-and-rectangle-chromium/error-context.md

  3) [firefox] › test/app-spot-comment.spec.js:687:1 › comparison mockup uses its exact file, entry and authorized media route 

    Error: expect(locator).toHaveAttribute(expected) failed

    Locator:  locator('#picture iframe')
    Expected: "/wheelchair/api/threads/e87c8cb97bdc/comparison/group1/entry2/mockup"
    Received: ""
    Timeout:  5000ms

    Call log:
      - Expect "toHaveAttribute" with timeout 5000ms
      - waiting for locator('#picture iframe')
        14 × locator resolved to <iframe sandbox="" tabindex="-1" scrolling="no" class="picture-mockup" title="Mockup: Home mockup" srcdoc="<h1>Bound mockup</h1>"></iframe>
           - unexpected value "null"


      696 |   const frame = page.locator('#picture iframe');
      697 |   await expect(frame).toHaveAttribute('sandbox', '');
    > 698 |   await expect(frame).toHaveAttribute('src', `/wheelchair/api/threads/${made.id}/comparison/group1/entry2/mockup`);
          |                       ^
      699 |   await expect(page.locator('#download-html')).toHaveAttribute('href', `/wheelchair/api/threads/${made.id}/comparison/group1/entry2/download`);
      700 |   const bodies = [];
      701 |   await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-d1ba1ff177aa-w54/viewer/test/app-spot-comment.spec.js:698:23

    Error Context: test-results/app-spot-comment-compariso-f4d3d--and-authorized-media-route-firefox/error-context.md

    Error Context: test-results/app-spot-comment-compariso-f4d3d--and-authorized-media-route-firefox/error-context.md

  4) [firefox] › test/app-spot-comment.spec.js:710:1 › comparison repeated mockup entries retain exact routes and send full-size point and rectangle 

    Error: expect(locator).toHaveAttribute(expected) failed

    Locator:  locator('#picture iframe')
    Expected: "/wheelchair/api/threads/d1de90484124/comparison/group1/entry1/mockup"
    Received: ""
    Timeout:  5000ms

    Call log:
      - Expect "toHaveAttribute" with timeout 5000ms
      - waiting for locator('#picture iframe')
        14 × locator resolved to <iframe sandbox="" tabindex="-1" scrolling="no" class="picture-mockup" title="Mockup: Home mockup" srcdoc="<h1>Bound mockup</h1>"></iframe>
           - unexpected value "null"


      721 |   for (const entry of ['entry1', 'entry2']) {
      722 |     await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&comparison=group1&entry=${entry}&view=mockup`);
    > 723 |     await expect(page.locator('#picture iframe')).toHaveAttribute('src', `/wheelchair/api/threads/${made.id}/comparison/group1/${entry}/mockup`);
          |                                                   ^
      724 |     await expect(page.locator('#back')).toHaveAttribute('href', `/wheelchair/app/thread?id=${made.id}#row-comparison%3Agroup1%3A${entry}`);
      725 |     await page.getByRole('button', { name: 'Comment on a spot' }).click(); await waitForPictureLayout(page);
      726 |     if (entry === 'entry1') {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-d1ba1ff177aa-w54/viewer/test/app-spot-comment.spec.js:723:51

    Error Context: test-results/app-spot-comment-compariso-e6249-ll-size-point-and-rectangle-firefox/error-context.md

    Error Context: test-results/app-spot-comment-compariso-e6249-ll-size-point-and-rectangle-firefox/error-context.md

  4 failed
    [chromium] › test/app-spot-comment.spec.js:687:1 › comparison mockup uses its exact file, entry and authorized media route 
    [chromium] › test/app-spot-comment.spec.js:710:1 › comparison repeated mockup entries retain exact routes and send full-size point and rectangle 
    [firefox] › test/app-spot-comment.spec.js:687:1 › comparison mockup uses its exact file, entry and authorized media route 
    [firefox] › test/app-spot-comment.spec.js:710:1 › comparison repeated mockup entries retain exact routes and send full-size point and rectangle 
  34 passed (45.9s)
```

Same command (second run): exit 1

```text
  ✓  16 [chromium] › test/app-screenshot-view.spec.js:162:1 › comparison does not open a retracted built card embedded in the target (324ms)
  ✓   1 [chromium] › test/app-chat-stability.spec.js:449:1 › package polls skip full chat comparison on unchanged and unrelated changes, but update relevant roadmap (10.9s)
  ✓  18 [chromium] › test/app-chat-stability.spec.js:1206:1 › an off-page comparison keeps its selected media and focus across a report revision (2.4s)
  ✓  19 [chromium] › test/app-spot-comment.spec.js:687:1 › comparison mockup uses its exact file, entry and authorized media route (585ms)
  ✓  20 [chromium] › test/app-spot-comment.spec.js:712:1 › comparison repeated mockup entries retain exact routes and send full-size point and rectangle (892ms)
(node:2042941) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  21 [firefox] › test/app-chat-stability.spec.js:449:1 › package polls skip full chat comparison on unchanged and unrelated changes, but update relevant roadmap (11.6s)
  ✓  22 [firefox] › test/app-chat-stability.spec.js:1206:1 › an off-page comparison keeps its selected media and focus across a report revision (2.8s)
  ✓  23 [firefox] › test/app-mockups.spec.js:1462:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (718ms)
  ✓  24 [firefox] › test/app-mockups.spec.js:1474:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (757ms)
  ✓  25 [firefox] › test/app-mockups.spec.js:1491:3 › comparison row fixture › comparison checks a previously displayed Mockup on reselect and retries in place (1.0s)
  ✓  26 [firefox] › test/app-mockups.spec.js:1516:3 › comparison row fixture › comparison treats a missing Mockup as terminal (658ms)
  ✓  27 [firefox] › test/app-mockups.spec.js:1525:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (762ms)
  ✓  28 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 390px (782ms)
  ✓  29 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 1440px (772ms)
  ✘  17 [chromium] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable (30.0s)
(node:2044882) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  30 [firefox] › test/app-mockups.spec.js:1548:5 › comparison row fixture › selected comparison and below-list geometry at 320px (1.9s)
  ✓  31 [firefox] › test/app-screenshot-view.spec.js:107:1 › an exact comparison built target opens its image and returns to the entry (1.2s)
  ✓  32 [firefox] › test/app-mockups.spec.js:1592:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (791ms)
  ✓  33 [firefox] › test/app-screenshot-view.spec.js:120:1 › an unavailable comparison half explains its state (660ms)
  ✓  35 [firefox] › test/app-screenshot-view.spec.js:132:1 › comparison temporary half retries through its exact compact target (828ms)
  ✓  34 [firefox] › test/app-mockups.spec.js:1604:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates (1.7s)
  ✓  36 [firefox] › test/app-screenshot-view.spec.js:150:1 › comparison ignores a compact target for another entry (762ms)
  ✓  38 [firefox] › test/app-screenshot-view.spec.js:162:1 › comparison does not open a retracted built card embedded in the target (689ms)
  ✓  37 [firefox] › test/app-spot-comment.spec.js:687:1 › comparison mockup uses its exact file, entry and authorized media route (1.1s)
  ✓  40 [firefox] › test/app-spot-comment.spec.js:712:1 › comparison repeated mockup entries retain exact routes and send full-size point and rectangle (1.4s)
  ✘  39 [firefox] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable (30.0s)


  1) [chromium] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable 

    Test timeout of 30000ms exceeded.

    Error: locator.click: Test timeout of 30000ms exceeded.
    Call log:
      - waiting for getByRole('button', { name: 'Retry' })


      183 |   await page.route(`**/threads/${made.id}/comparison/group1/entry2/mockup`, route => { reads++; return route.fulfill(reads === 1 ? { status: 503 } : { contentType: 'text/html', body: '<h1>Recovered</h1>' }); });
      184 |   await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&comparison=group1&entry=entry2&view=mockup`);
    > 185 |   await page.getByRole('button', { name: 'Retry' }).click();
          |                                                     ^
      186 |   await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
      187 |   await page.getByRole('button', { name: 'Retry' }).click();
      188 |   await expect(page.frameLocator('#picture iframe').getByText('Recovered')).toBeVisible();
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-d1ba1ff177aa-w54/viewer/test/app-screenshot-view.spec.js:185:53

    Error Context: test-results/app-screenshot-view-compar-53f32-mpact-state-stays-retryable-chromium/error-context.md

    Error Context: test-results/app-screenshot-view-compar-53f32-mpact-state-stays-retryable-chromium/error-context.md

  2) [firefox] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable 

    Test timeout of 30000ms exceeded.

    Error: locator.click: Test timeout of 30000ms exceeded.
    Call log:
      - waiting for getByRole('button', { name: 'Retry' })


      183 |   await page.route(`**/threads/${made.id}/comparison/group1/entry2/mockup`, route => { reads++; return route.fulfill(reads === 1 ? { status: 503 } : { contentType: 'text/html', body: '<h1>Recovered</h1>' }); });
      184 |   await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&comparison=group1&entry=entry2&view=mockup`);
    > 185 |   await page.getByRole('button', { name: 'Retry' }).click();
          |                                                     ^
      186 |   await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
      187 |   await page.getByRole('button', { name: 'Retry' }).click();
      188 |   await expect(page.frameLocator('#picture iframe').getByText('Recovered')).toBeVisible();
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-d1ba1ff177aa-w54/viewer/test/app-screenshot-view.spec.js:185:53

    Error Context: test-results/app-screenshot-view-compar-53f32-mpact-state-stays-retryable-firefox/error-context.md

    Error Context: test-results/app-screenshot-view-compar-53f32-mpact-state-stays-retryable-firefox/error-context.md

  2 failed
    [chromium] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable 
    [firefox] › test/app-screenshot-view.spec.js:174:1 › comparison retry reads the exact mockup even when compact state stays retryable 
  38 passed (1.2m)
```

`git diff --check`: exit 0, no output.

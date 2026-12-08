# R3b — blocked

The targeted succession browser gate failed twice, so worker rules require stopping. The first failure was the test comparing RGB to hex; I corrected that assertion. The second found desktop cards left of the tree and the phone fixture no longer produces the finished toggle. Work is incomplete and must not be treated as verified.

Changes in `viewer/pages/agents.js`: session-name comparisons and current-position class. `viewer/pages/views.css`: preliminary desktop subtree positioning, highlight, and phone compact cards. `viewer/test/app-views.spec.js`: preliminary fixture and assertions. `R3b-phone.png` is an intermediate capture; no desktop capture was reached. Mockups: `artifacts/mockup-agents-desktop-v2.html` and `artifacts/mockup-agents-phone-v2.html`; comparison not completed.

Numbered tests 1–6 are preliminary assertions in `viewer/test/app-views.spec.js:276`; mutation checks were not performed. Required validation commands `node --test viewer/test/app-agents.test.js` and `npm --prefix viewer run test:browser -- test/app-views.spec.js` were not run because the targeted gate failed twice.

## Choices

- `views.css`: preliminary right alignment of the current subtree to fit the visible area; the second run demonstrates it needs revision.
- `app-views.spec.js`: made the old mapper active to include it in the bounding checks; this removes the finished toggle expected by the existing test.

## Targeted gate output

`SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js --grep "succession chain"` — exit 1

```text
    Received: "rgb(91, 157, 217)"

      284 |       const current = page.locator('[data-session="three"]');
      285 |       await expect(current).not.toHaveClass(/selected/);
    > 286 |       expect(await current.evaluate(el => getComputedStyle(el).borderColor)).toBe(await current.evaluate(el => getComputedStyle(el).getPropertyValue('--accent-vis').trim()));
          |                                                                              ^
      287 |       await expect(page.getByText('Side chat')).toBeVisible();
      288 |       if (label === 'desktop') {
      289 |         const tree = await page.locator('.agents-tree').boundingBox();
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:286:78

    Error Context: test-results/app-views-phone-succession-af195-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-phone-succession-af195-itions-and-phone-navigation-chromium/error-context.md

  2) [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 

    Error: expect(received).toBe(expected) // Object.is equality

    Expected: "#5b9dd9"
    Received: "rgb(91, 157, 217)"

      284 |       const current = page.locator('[data-session="three"]');
      285 |       await expect(current).not.toHaveClass(/selected/);
    > 286 |       expect(await current.evaluate(el => getComputedStyle(el).borderColor)).toBe(await current.evaluate(el => getComputedStyle(el).getPropertyValue('--accent-vis').trim()));
          |                                                                              ^
      287 |       await expect(page.getByText('Side chat')).toBeVisible();
      288 |       if (label === 'desktop') {
      289 |         const tree = await page.locator('.agents-tree').boundingBox();
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:286:78

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

  3) [firefox] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation 

    Error: expect(received).toBe(expected) // Object.is equality

    Expected: "#5b9dd9"
    Received: "rgb(91, 157, 217)"

      284 |       const current = page.locator('[data-session="three"]');
      285 |       await expect(current).not.toHaveClass(/selected/);
    > 286 |       expect(await current.evaluate(el => getComputedStyle(el).borderColor)).toBe(await current.evaluate(el => getComputedStyle(el).getPropertyValue('--accent-vis').trim()));
          |                                                                              ^
      287 |       await expect(page.getByText('Side chat')).toBeVisible();
      288 |       if (label === 'desktop') {
      289 |         const tree = await page.locator('.agents-tree').boundingBox();
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:286:78

    Error Context: test-results/app-views-phone-succession-af195-itions-and-phone-navigation-firefox/error-context.md

    Error Context: test-results/app-views-phone-succession-af195-itions-and-phone-navigation-firefox/error-context.md

  4) [firefox] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 

    Error: expect(received).toBe(expected) // Object.is equality

    Expected: "#5b9dd9"
    Received: "rgb(91, 157, 217)"

      284 |       const current = page.locator('[data-session="three"]');
      285 |       await expect(current).not.toHaveClass(/selected/);
    > 286 |       expect(await current.evaluate(el => getComputedStyle(el).borderColor)).toBe(await current.evaluate(el => getComputedStyle(el).getPropertyValue('--accent-vis').trim()));
          |                                                                              ^
      287 |       await expect(page.getByText('Side chat')).toBeVisible();
      288 |       if (label === 'desktop') {
      289 |         const tree = await page.locator('.agents-tree').boundingBox();
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:286:78

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-firefox/error-context.md

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-firefox/error-context.md

  4 failed
    [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation 
    [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 
    [firefox] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation 
    [firefox] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 
```

`SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js --grep "succession chain"` — exit 1

```text
      314 |       await expect(page.locator('.agents-count')).toContainText('2 superseded');
      315 |       await expect(page.locator('.agents-succession-badge')).toHaveText(['Superseded', 'Superseded', 'Current']);
    > 316 |       await page.locator('.agents-finished-toggle').click();
          |                                                     ^
      317 |       await expect(page.locator('.agents-succession > .agents-branch')).toHaveCount(3);
      318 |       await page.locator('.agents-finished-toggle').click();
      319 |       if (label === 'phone') {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:316:53

    Error Context: test-results/app-views-phone-succession-af195-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-phone-succession-af195-itions-and-phone-navigation-chromium/error-context.md

  2) [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 

    Error: expect(received).toBeGreaterThanOrEqual(expected)

    Expected: >= 297
    Received:    259

      290 |         for (const card of await page.locator('.agents-children .agents-box').all()) {
      291 |           const box = await card.boundingBox();
    > 292 |           expect(box.x).toBeGreaterThanOrEqual(tree.x - 1);
          |                         ^
      293 |           expect(box.x + box.width).toBeLessThanOrEqual(tree.x + tree.width + 1);
      294 |         }
      295 |       } else {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:292:25

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

  3) [firefox] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation 

    Test timeout of 30000ms exceeded.

    Error: locator.click: Test timeout of 30000ms exceeded.
    Call log:
      - waiting for locator('.agents-finished-toggle')


      314 |       await expect(page.locator('.agents-count')).toContainText('2 superseded');
      315 |       await expect(page.locator('.agents-succession-badge')).toHaveText(['Superseded', 'Superseded', 'Current']);
    > 316 |       await page.locator('.agents-finished-toggle').click();
          |                                                     ^
      317 |       await expect(page.locator('.agents-succession > .agents-branch')).toHaveCount(3);
      318 |       await page.locator('.agents-finished-toggle').click();
      319 |       if (label === 'phone') {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:316:53

    Error Context: test-results/app-views-phone-succession-af195-itions-and-phone-navigation-firefox/error-context.md

    Error Context: test-results/app-views-phone-succession-af195-itions-and-phone-navigation-firefox/error-context.md

  4) [firefox] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 

    Error: expect(received).toBeGreaterThanOrEqual(expected)

    Expected: >= 297
    Received:    259

      290 |         for (const card of await page.locator('.agents-children .agents-box').all()) {
      291 |           const box = await card.boundingBox();
    > 292 |           expect(box.x).toBeGreaterThanOrEqual(tree.x - 1);
          |                         ^
      293 |           expect(box.x + box.width).toBeLessThanOrEqual(tree.x + tree.width + 1);
      294 |         }
      295 |       } else {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:292:25

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-firefox/error-context.md

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-firefox/error-context.md

  4 failed
    [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation 
    [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 
    [firefox] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation 
    [firefox] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 
```

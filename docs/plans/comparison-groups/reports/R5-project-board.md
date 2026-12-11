# R5-1 report: phone board hold across a redraw

## Changed
`viewer/test/app-project-board.spec.js`, `hold` helper: replaced `scrollIntoViewIfNeeded` + `boundingBox` + `mouse.move` with `await target.hover({ timeout: 5000 });`. Mouse down, 460 ms press and mouse up are unchanged. No other assertion or application code changed.

## Diff
```
 async function hold(page, target) {
-  await target.scrollIntoViewIfNeeded(); const box = await target.boundingBox();
-  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
+  await target.hover({ timeout: 5000 }); await page.mouse.down();
   await page.waitForTimeout(460); await page.mouse.up();
 }
```

## Validation
- `npm --prefix viewer run test:browser -- test/app-project-board.spec.js --project chromium`: exit 0, 25 passed.
- Same with `--grep 'phone hold places in both modes, supports chevrons and tears down at breakpoint' --repeat-each 12`: exit 0, 12 passed.
- `git diff --check`: exit 0.

## Choices
none

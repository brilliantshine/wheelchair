# R4b — attempt 2 blocked

The standard desktop fixture failed the same bounds assertion in two successive mutation runs, so the two-failure rule stopped this attempt. Both failures are independent of the deliberately mutated account and phone code: the last child card bottom was 777.359375 px against the allowed 773 px. The attempted 28 px clearance in `viewer/pages/agents.js:420` is a likely contributor, but this was not verified. The product code remains partial and must not be accepted as complete.

The restart panel and Restart button blocks are unchanged in `git diff wc/0c86c36989b9 -- viewer/pages/agents.js`; the separate account line changes the comparison at `viewer/pages/agents.js:493`. The live-restart regression command passed.

In the original dense failure after `scrollIntoViewIfNeeded`, `elementFromPoint` for `old1` returned `<section class="agents-main">` because its centre was clipped to the left. The left extent adjustment is at `viewer/pages/agents.js:405`; subsequent focused dense checks passed in both browsers. A diagnostic probe also found earlier connector crossings; the placement now leaves space below prior cards and routes around blockers at `viewer/pages/agents.js:420` and `viewer/pages/agents.js:425`. The connector check at `viewer/test/app-views.spec.js:371` scrolls each card first, but currently checks connectors from other succession positions only; it does not establish clearance against unrelated cards within the same position.

The saved account line remains at `viewer/pages/agents.js:493`, and the phone connector at `viewer/pages/views.css:675`. The account mutation never reached the name assertion due to the standard bounds failure. The phone mutation changed connector height but did not disconnect it, and its phone test passed, so it did not establish mutation coverage. Both mutations were restored.

| Brief test | Test and location | Result |
|---|---|---|
| 1. Dense fixture | `dense succession children do not overlap or obstruct connectors`, `viewer/test/app-views.spec.js:356` | Focused pass in Chromium and Firefox; connector check limited as noted above |
| 2. Standard fixture | `succession chain shows account positions and phone navigation`, `viewer/test/app-views.spec.js:276` | Desktop bounds failed twice in mutation runs |
| 3. Mutation-check dense test | Same dense test | Disabling offsets failed on the `old2` centre hit (target was `<strong class="agents-box-title">sub3</strong>`); restored |
| Saved account / phone connector | Same standard test | Account mutation did not reach assertion; phone mutation did not break the phone check |

Screenshots: `reports/R4b-desktop-standard.png` relates to `artifacts/mockup-agents-desktop-v2.html`, and `reports/R4b-phone.png` to `artifacts/mockup-agents-phone-v2.html`; both are from attempt 1, not this attempt. `reports/R4b-desktop-dense.png` relates to `artifacts/mockup-agents-desktop-v2.html`; dense fixture has additional children and grows vertically, and its initial screenshot clips the first child and current lead horizontally although scrolling reaches them. No new comparison against the supplied verifier captures was completed.

## Choices

- `viewer/pages/agents.js`: pad the left edge to make earlier children horizontally reachable when they extend beyond the succession content.
- `viewer/pages/agents.js`: on collision, place the moved subtree 28 px below all earlier cards to make room for connector segments; route right of the rightmost intervening card with 4 px clearance.
- `viewer/test/app-views.spec.js`: report the hit element and coordinates on a failed centre hit, and check pseudo-element border segments against cards in other positions after scrolling each card.

## Validation

The two required full validation commands were not run on attempt 2 because the standard gate failed twice and the brief requires stopping. Attempt 1's output is preserved below, and does not validate attempt 2.

### Restart regression

`npm --prefix viewer run test:browser -- test/app-views.spec.js -g 'live restart'`

```text
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js -g live restart


Running 32 tests using 2 workers

(node:4070901) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:4070903) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓   2 [chromium] › test/app-views.spec.js:678:5 › phone › live restart button appears only for eligible root leads including getting-ready leads (1.5s)
  ✓   3 [chromium] › test/app-views.spec.js:721:5 › phone › live restart confirms before posting, cancels cleanly, and prevents repeat submission (487ms)
  ✓   1 [firefox] › test/app-views.spec.js:678:5 › phone › live restart button appears only for eligible root leads including getting-ready leads (3.7s)
  ✓   5 [firefox] › test/app-views.spec.js:721:5 › phone › live restart confirms before posting, cancels cleanly, and prevents repeat submission (785ms)
  ✓   4 [chromium] › test/app-views.spec.js:771:5 › phone › live restart selects waiting replacement after pending poll and retries lost POST by same attempt (8.8s)
  ✓   7 [chromium] › test/app-views.spec.js:849:5 › phone › live restart respects user selection changes while pending (532ms)
  ✓   6 [firefox] › test/app-views.spec.js:771:5 › phone › live restart selects waiting replacement after pending poll and retries lost POST by same attempt (9.2s)
  ✓   9 [firefox] › test/app-views.spec.js:849:5 › phone › live restart respects user selection changes while pending (823ms)
  ✓   8 [chromium] › test/app-views.spec.js:883:5 › phone › live restart keeps failure and recovery link visible across refresh and refreshes on stale 409 (6.1s)
  ✓  11 [chromium] › test/app-views.spec.js:935:5 › phone › live restart preserves failure and recovery link across reload and ignores another tab failure (614ms)
  ✓  10 [firefox] › test/app-views.spec.js:883:5 › phone › live restart keeps failure and recovery link visible across refresh and refreshes on stale 409 (6.5s)
  ✓  13 [firefox] › test/app-views.spec.js:935:5 › phone › live restart preserves failure and recovery link across reload and ignores another tab failure (1.1s)
  ✓  12 [chromium] › test/app-views.spec.js:981:5 › phone › live restart reconciles pending outcome after reload, ignores unrelated attempt, and retries lost POST with same identity (7.9s)
  ✓  14 [firefox] › test/app-views.spec.js:981:5 › phone › live restart reconciles pending outcome after reload, ignores unrelated attempt, and retries lost POST with same identity (8.4s)
  ✓  15 [chromium] › test/app-views.spec.js:1066:5 › phone › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome (5.7s)
  ✓  17 [chromium] › test/app-views.spec.js:678:5 › desktop › live restart button appears only for eligible root leads including getting-ready leads (1.1s)
  ✓  18 [chromium] › test/app-views.spec.js:721:5 › desktop › live restart confirms before posting, cancels cleanly, and prevents repeat submission (422ms)
  ✓  19 [chromium] › test/app-views.spec.js:771:5 › desktop › live restart selects waiting replacement after pending poll and retries lost POST by same attempt (8.7s)
  ✓  20 [chromium] › test/app-views.spec.js:849:5 › desktop › live restart respects user selection changes while pending (478ms)
  ✓  16 [firefox] › test/app-views.spec.js:1066:5 › phone › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome (11.7s)
  ✓  22 [firefox] › test/app-views.spec.js:678:5 › desktop › live restart button appears only for eligible root leads including getting-ready leads (2.1s)
  ✓  23 [firefox] › test/app-views.spec.js:721:5 › desktop › live restart confirms before posting, cancels cleanly, and prevents repeat submission (1.9s)
  ✓  21 [chromium] › test/app-views.spec.js:883:5 › desktop › live restart keeps failure and recovery link visible across refresh and refreshes on stale 409 (6.2s)
  ✓  25 [chromium] › test/app-views.spec.js:935:5 › desktop › live restart preserves failure and recovery link across reload and ignores another tab failure (609ms)
  ✓  24 [firefox] › test/app-views.spec.js:771:5 › desktop › live restart selects waiting replacement after pending poll and retries lost POST by same attempt (8.9s)
  ✓  27 [firefox] › test/app-views.spec.js:849:5 › desktop › live restart respects user selection changes while pending (746ms)
  ✓  26 [chromium] › test/app-views.spec.js:981:5 › desktop › live restart reconciles pending outcome after reload, ignores unrelated attempt, and retries lost POST with same identity (8.0s)
  ✓  28 [firefox] › test/app-views.spec.js:883:5 › desktop › live restart keeps failure and recovery link visible across refresh and refreshes on stale 409 (6.5s)
  ✓  29 [chromium] › test/app-views.spec.js:1066:5 › desktop › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome (5.9s)
  ✓  30 [firefox] › test/app-views.spec.js:935:5 › desktop › live restart preserves failure and recovery link across reload and ignores another tab failure (1.1s)
  ✓  31 [firefox] › test/app-views.spec.js:981:5 › desktop › live restart reconciles pending outcome after reload, ignores unrelated attempt, and retries lost POST with same identity (8.5s)
  ✓  32 [firefox] › test/app-views.spec.js:1066:5 › desktop › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome (11.7s)

  32 passed (1.5m)

```

### Dense focused, first attempt

`SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js -g 'dense succession'`

```text
exit 1

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js -g dense succession


Running 4 tests using 2 workers

(node:4085535) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:4085536) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  -  1 [chromium] › test/app-views.spec.js:356:5 › phone › dense succession children do not overlap or obstruct connectors
  ✘  3 [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (360ms)
  -  2 [firefox] › test/app-views.spec.js:356:5 › phone › dense succession children do not overlap or obstruct connectors
  ✘  4 [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (952ms)


  1) [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 

    Error: expect(received).toMatchObject(expected)

    - Expected  - 1
    + Received  + 1

      Object {
    -   "ok": true,
    +   "ok": false,
      }

      365 |       for (let i = 0; i < cards.length; i++) {
      366 |         await cards[i].scrollIntoViewIfNeeded();
    > 367 |         expect(await cards[i].evaluate(el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { name: el.dataset.session, x: r.x, y: r.y, hit: hit?.outerHTML.slice(0, 150), ok: hit?.closest('.agents-box') === el }; })).toMatchObject({ ok: true });
          |                                                                                                                                                                                                                                                                                                             ^
      368 |         for (let j = i + 1; j < cards.length; j++) { const a = await cards[i].boundingBox(), b = await cards[j].boundingBox(); expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true); }
      369 |       }
      370 |       const crossing = [];
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:367:301

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-chromium/error-context.md

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-chromium/error-context.md

  2) [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 

    Error: expect(received).toMatchObject(expected)

    - Expected  - 1
    + Received  + 1

      Object {
    -   "ok": true,
    +   "ok": false,
      }

      365 |       for (let i = 0; i < cards.length; i++) {
      366 |         await cards[i].scrollIntoViewIfNeeded();
    > 367 |         expect(await cards[i].evaluate(el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { name: el.dataset.session, x: r.x, y: r.y, hit: hit?.outerHTML.slice(0, 150), ok: hit?.closest('.agents-box') === el }; })).toMatchObject({ ok: true });
          |                                                                                                                                                                                                                                                                                                             ^
      368 |         for (let j = i + 1; j < cards.length; j++) { const a = await cards[i].boundingBox(), b = await cards[j].boundingBox(); expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true); }
      369 |       }
      370 |       const crossing = [];
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:367:301

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-firefox/error-context.md

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-firefox/error-context.md

  2 failed
    [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 
    [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 
  2 skipped

```

### Dense focused after layout changes

`SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js -g 'dense succession'`

```text
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js -g dense succession


Running 4 tests using 2 workers

(node:4098240) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:4098239) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  -  2 [chromium] › test/app-views.spec.js:356:5 › phone › dense succession children do not overlap or obstruct connectors
  -  1 [firefox] › test/app-views.spec.js:356:5 › phone › dense succession children do not overlap or obstruct connectors
  ✓  3 [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (1.1s)
  ✓  4 [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (1.6s)

  2 skipped
  2 passed (6.0s)

```

### Dense mutation: offsets disabled, then restored

`npm --prefix viewer run test:browser -- test/app-views.spec.js -g 'dense succession'`

```text
exit 1

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js -g dense succession


Running 4 tests using 2 workers

(node:4099258) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:4099259) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  -  1 [chromium] › test/app-views.spec.js:356:5 › phone › dense succession children do not overlap or obstruct connectors
  ✘  3 [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (464ms)
  -  2 [firefox] › test/app-views.spec.js:356:5 › phone › dense succession children do not overlap or obstruct connectors
  ✘  4 [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (967ms)


  1) [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 

    Error: {"name":"old2","x":472,"y":415.359375,"hit":"<strong class=\"agents-box-title\">sub3</strong>","ok":false}

    expect(received).toBe(expected) // Object.is equality

    Expected: true
    Received: false

      366 |         await cards[i].scrollIntoViewIfNeeded();
      367 |         const hit = await cards[i].evaluate(el => { const r = el.getBoundingClientRect(); const target = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { name: el.dataset.session, x: r.x, y: r.y, hit: target?.outerHTML.slice(0, 150) || null, ok: target?.closest('.agents-box') === el }; });
    > 368 |         expect(hit.ok, JSON.stringify(hit)).toBe(true);
          |                                             ^
      369 |         for (let j = i + 1; j < cards.length; j++) { const a = await cards[i].boundingBox(), b = await cards[j].boundingBox(); expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true); }
      370 |       }
      371 |       const crossing = [];
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:368:45

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-chromium/error-context.md

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-chromium/error-context.md

  2) [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 

    Error: {"name":"old2","x":472,"y":415.3999938964844,"hit":"<strong class=\"agents-box-title\">sub3</strong>","ok":false}

    expect(received).toBe(expected) // Object.is equality

    Expected: true
    Received: false

      366 |         await cards[i].scrollIntoViewIfNeeded();
      367 |         const hit = await cards[i].evaluate(el => { const r = el.getBoundingClientRect(); const target = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { name: el.dataset.session, x: r.x, y: r.y, hit: target?.outerHTML.slice(0, 150) || null, ok: target?.closest('.agents-box') === el }; });
    > 368 |         expect(hit.ok, JSON.stringify(hit)).toBe(true);
          |                                             ^
      369 |         for (let j = i + 1; j < cards.length; j++) { const a = await cards[i].boundingBox(), b = await cards[j].boundingBox(); expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true); }
      370 |       }
      371 |       const crossing = [];
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:368:45

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-firefox/error-context.md

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-firefox/error-context.md

  2 failed
    [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 
    [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 
  2 skipped

```

### Account mutation: live name substituted, then restored

`npm --prefix viewer run test:browser -- test/app-views.spec.js -g 'succession chain' --project=chromium`

```text
exit 1

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js -g succession chain --project=chromium


Running 2 tests using 1 worker

(node:4101293) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  1 [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (533ms)
  ✘  2 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (329ms)


  1) [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 

    Error: expect(received).toBeLessThanOrEqual(expected)

    Expected: <= 773
    Received:    777.359375

      301 |           expect(box.x + box.width).toBeLessThanOrEqual(tree.x + tree.width + 1);
      302 |           expect(box.y).toBeGreaterThanOrEqual(tree.y - 1);
    > 303 |           expect(box.y + box.height).toBeLessThanOrEqual(tree.y + tree.height + 1);
          |                                      ^
      304 |         }
      305 |         const cards = await page.locator('.agents-children .agents-box').all();
      306 |         for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:303:38

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

  1 failed
    [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 
  1 passed (3.6s)

```

### Phone mutation: connector height changed, then restored

`npm --prefix viewer run test:browser -- test/app-views.spec.js -g 'succession chain' --project=chromium`

```text
exit 1

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js -g succession chain --project=chromium


Running 2 tests using 1 worker

(node:4101751) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  1 [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (550ms)
  ✘  2 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (367ms)


  1) [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 

    Error: expect(received).toBeLessThanOrEqual(expected)

    Expected: <= 773
    Received:    777.359375

      301 |           expect(box.x + box.width).toBeLessThanOrEqual(tree.x + tree.width + 1);
      302 |           expect(box.y).toBeGreaterThanOrEqual(tree.y - 1);
    > 303 |           expect(box.y + box.height).toBeLessThanOrEqual(tree.y + tree.height + 1);
          |                                      ^
      304 |         }
      305 |         const cards = await page.locator('.agents-children .agents-box').all();
      306 |         for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:303:38

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

  1 failed
    [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation 
  1 passed (3.7s)

```

## Earlier attempt

# R4b — blocked

Partial implementation: saved account in the details panel (`viewer/pages/agents.js:489`); per-position collision offsets and tentative connector routing (`viewer/pages/agents.js:394`, `viewer/pages/views.css:668`); phone connector (`viewer/pages/views.css:675`). These changes are not verified and must not be accepted as complete.

The dense browser fixture failed center hit testing in both focused and full runs; the two-failure rule stopped further iteration. Connector crossing assertions were added but have not been reached in the failed fixture. An accidental out-of-scope-variable reference in the restart panel caused the live restart failures in the full run; it was removed after the run started, but the final tree has not been retested. Mutation checks were not performed. The dense screenshot was not captured because the test fails before capture.

| Brief test | Test and location | Result |
|---|---|---|
| 1 dense fixture | `dense succession children do not overlap or obstruct connectors`, `viewer/test/app-views.spec.js:356` | Failed hit test; connector assertion not reached |
| 2 standard fixture | `succession chain shows account positions and phone navigation`, `viewer/test/app-views.spec.js:276` | Passed in focused run |
| 3 mutation | Dense fixture above | Not performed |
| Saved account and phone connector | Standard fixture above | Passed in focused run; not mutation checked |

Screenshots: `reports/R4b-desktop-standard.png` relates to `artifacts/mockup-agents-desktop-v2.html`; the current subtree sits lower and workers shift left. `reports/R4b-phone.png` relates to `artifacts/mockup-agents-phone-v2.html`; fixture content differs. The verifier's supplied mockup image paths were unavailable, so a fresh visual comparison was not completed.

## Choices

- `viewer/pages/agents.js`: tentative connector detour passes to the right of blocking cards with 4px clearance.

## Validation

### `node --test viewer/test/app-agents.test.js`

```text
exit 0
ok 9 - tree handles old leads, orphans, ordering, exclusions and cycles
  ---
  duration_ms: 0.435395
  type: 'test'
  ...
# Subtest: agents reads stage from worktree or saved status without one
ok 10 - agents reads stage from worktree or saved status without one
  ---
  duration_ms: 13.355473
  type: 'test'
  ...
# Subtest: review rounds use latest fixing or clean card including replaced cards
ok 11 - review rounds use latest fixing or clean card including replaced cards
  ---
  duration_ms: 0.384788
  type: 'test'
  ...
# Subtest: review reports and finished timestamps use the newest result
ok 12 - review reports and finished timestamps use the newest result
  ---
  duration_ms: 0.487585
  type: 'test'
  ...
# Subtest: agents carry the account name and the latest move, with removed accounts named as such
ok 13 - agents carry the account name and the latest move, with removed accounts named as such
  ---
  duration_ms: 0.393325
  type: 'test'
  ...
# Subtest: archived packages with leads remain in the agents payload
ok 14 - archived packages with leads remain in the agents payload
  ---
  duration_ms: 1.220371
  type: 'test'
  ...
# Subtest: merged cards do not make the lead need the user
ok 15 - merged cards do not make the lead need the user
  ---
  duration_ms: 0.162131
  type: 'test'
  ...
# Subtest: agents expose verified and merged stages and null for unopened package items
ok 16 - agents expose verified and merged stages and null for unopened package items
  ---
  duration_ms: 0.551929
  type: 'test'
  ...
# Subtest: compacted sessions preserve has_brief, fallback display_title and hide private brief fields
ok 17 - compacted sessions preserve has_brief, fallback display_title and hide private brief fields
  ---
  duration_ms: 0.821526
  type: 'test'
  ...
# Subtest: agents expose restart_eligible and redacted restart outcome for live root leads
ok 18 - agents expose restart_eligible and redacted restart outcome for live root leads
  ---
  duration_ms: 0.481334
  type: 'test'
  ...
# Subtest: agents expose bounded public restart_history alongside latest restart outcome
ok 19 - agents expose bounded public restart_history alongside latest restart outcome
  ---
  duration_ms: 0.213189
  type: 'test'
  ...
# Subtest: succession positions preserve handoffs, restart attribution and compact projection
ok 20 - succession positions preserve handoffs, restart attribution and compact projection
  ---
  duration_ms: 2.570712
  type: 'test'
  ...
1..20
# tests 20
# suites 0
# pass 20
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 119.372148
```

### `SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js`

```text
exit 1

      955 |       await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      956 |       await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
    > 957 |       await expect(page.locator('.agents-restart-error')).toHaveText('Replacement could not start: no accounts');
          |                                                           ^
      958 |       await expect(page.locator('.agents-restart-recovery')).toHaveAttribute('href', '/wheelchair/app/thread?id=a');
      959 |
      960 |       await page.reload();
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:957:59

    Error Context: test-results/app-views-phone-live-resta-57fff-ignores-another-tab-failure-firefox/error-context.md

    Error Context: test-results/app-views-phone-live-resta-57fff-ignores-another-tab-failure-firefox/error-context.md

  10) [firefox] › test/app-views.spec.js:1045:5 › phone › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome 

    Error: expect(locator).toHaveText(expected) failed

    Locator: locator('.agents-restart-error')
    Expected: "First attempt failed"
    Timeout: 5000ms
    Error: element(s) not found

    Call log:
      - Expect "toHaveText" with timeout 5000ms
      - waiting for locator('.agents-restart-error')


      1204 |       await openPage(page, context, '/app/agents?lead=b&agent=wc-b-lead');
      1205 |       await page.reload();
    > 1206 |       await expect(page.locator('.agents-restart-error')).toHaveText('First attempt failed');
           |                                                           ^
      1207 |       await expect(page.locator('.agents-restart-recovery')).toHaveCount(0);
      1208 |       expect(postsB).toBe(1);
      1209 |     });
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:1206:59

    Error Context: test-results/app-views-phone-live-resta-5200e-b-supersedes-latest-outcome-firefox/error-context.md

    Error Context: test-results/app-views-phone-live-resta-5200e-b-supersedes-latest-outcome-firefox/error-context.md

  11) [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 

    Error: expect(received).toMatchObject(expected)

    - Expected  - 1
    + Received  + 1

      Object {
    -   "ok": true,
    +   "ok": false,
      }

      873 |       await page.locator('[data-session="wc-a-worker"]').click();
      874 |       await expect(page).toHaveURL(/agent=wc-a-worker/);
    > 875 |       await expect(page.locator('#agents-side')).toContainText('Worker task');
          |             ^
      876 |
      877 |       releasePost();
      878 |       await expect.poll(() => page.locator('[data-session="wc-a-lead-2"]').count()).toBe(1);
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:875:13

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-firefox/error-context.md

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-firefox/error-context.md

  11 failed
    [chromium] › test/app-views.spec.js:862:5 › phone › live restart keeps failure and recovery link visible across refresh and refreshes on stale 409 
    [chromium] › test/app-views.spec.js:914:5 › phone › live restart preserves failure and recovery link across reload and ignores another tab failure 
    [chromium] › test/app-views.spec.js:1045:5 › phone › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome 
    [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 
    [chromium] › test/app-views.spec.js:862:5 › desktop › live restart keeps failure and recovery link visible across refresh and refreshes on stale 409 
    [chromium] › test/app-views.spec.js:914:5 › desktop › live restart preserves failure and recovery link across reload and ignores another tab failure 
    [chromium] › test/app-views.spec.js:1045:5 › desktop › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome 
    [firefox] › test/app-views.spec.js:862:5 › phone › live restart keeps failure and recovery link visible across refresh and refreshes on stale 409 
    [firefox] › test/app-views.spec.js:914:5 › phone › live restart preserves failure and recovery link across reload and ignores another tab failure 
    [firefox] › test/app-views.spec.js:1045:5 › phone › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome 
    [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 
  30 skipped
  163 passed (5.0m)
```

### `SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js -g succession`

```text
exit 1

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js -g succession chain|dense succession


Running 8 tests using 2 workers

(node:3983646) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:3983647) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  1 [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (807ms)
  -  3 [chromium] › test/app-views.spec.js:356:5 › phone › dense succession children do not overlap or obstruct connectors
  ✓  4 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (1.0s)
  ✘  5 [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (418ms)
  ✓  2 [firefox] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (2.4s)
  -  6 [firefox] › test/app-views.spec.js:356:5 › phone › dense succession children do not overlap or obstruct connectors
  ✓  7 [firefox] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (1.3s)
  ✘  8 [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (740ms)


  1) [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 

    Error: expect(received).toBe(expected) // Object.is equality

    Expected: true
    Received: false

      365 |       for (let i = 0; i < cards.length; i++) {
      366 |         await cards[i].scrollIntoViewIfNeeded();
    > 367 |         expect(await cards[i].evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.agents-box') === el; })).toBe(true);
          |                                                                                                                                                                                                       ^
      368 |         for (let j = i + 1; j < cards.length; j++) { const a = await cards[i].boundingBox(), b = await cards[j].boundingBox(); expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true); }
      369 |       }
      370 |       const crossing = await page.locator('.agents-succession').evaluate(row => {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:367:199

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-chromium/error-context.md

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-chromium/error-context.md

  2) [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 

    Error: expect(received).toBe(expected) // Object.is equality

    Expected: true
    Received: false

      365 |       for (let i = 0; i < cards.length; i++) {
      366 |         await cards[i].scrollIntoViewIfNeeded();
    > 367 |         expect(await cards[i].evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.agents-box') === el; })).toBe(true);
          |                                                                                                                                                                                                       ^
      368 |         for (let j = i + 1; j < cards.length; j++) { const a = await cards[i].boundingBox(), b = await cards[j].boundingBox(); expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true); }
      369 |       }
      370 |       const crossing = await page.locator('.agents-succession').evaluate(row => {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:367:199

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-firefox/error-context.md

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-firefox/error-context.md

  2 failed
    [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 
    [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors 
  2 skipped
  4 passed (10.8s)
```


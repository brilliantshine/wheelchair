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


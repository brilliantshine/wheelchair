# R4b — attempt 3

The standard desktop fixture passes its original 1280 × 800 bounds at 100% in Chromium and Firefox. A Chromium probe measured the lowest card edge at 757.36 px against the existing 773 px limit. The dense fixture passes the card overlap, centre hit-test and connector clearance checks in both browsers.

- `viewer/pages/agents.js:417` moves a colliding subtree 8 px below the intersecting content. The route check at `viewer/pages/agents.js:430` considers the vertical drop and child rail. A routed subtree gets 28 px of clearance at `viewer/pages/agents.js:433` and a connector 4 px to the right of the blocking cards or its drop point at `viewer/pages/agents.js:435`. The detour uses `viewer/pages/views.css:670`.
- `viewer/pages/agents.js:506` reads the saved account name for the selected superseded position. `viewer/pages/views.css:675` joins the phone connector to the child rail.
- `viewer/test/app-views.spec.js:377` checks connectors against unrelated cards anywhere in the succession tree. It skips only the card at the connector's own endpoint.

| Brief test | Test and assertion |
|---|---|
| 1. Dense desktop fixture | `dense succession children do not overlap or obstruct connectors` in `viewer/test/app-views.spec.js:356`, with checks at lines 368, 369 and 401 |
| 2. Standard desktop fixture | `succession chain shows account positions and phone navigation` in `viewer/test/app-views.spec.js:276`, with bottom bounds at line 303, overlap at line 308 and hit testing at line 310 |
| 3. Dense mutation | `dense succession children do not overlap or obstruct connectors` in `viewer/test/app-views.spec.js:356`, with failures at lines 368 and 401 |
| Saved account | `succession chain shows account positions and phone navigation` in `viewer/test/app-views.spec.js:276`, with saved name at line 352 |
| Phone connector | `succession chain shows account positions and phone navigation` in `viewer/test/app-views.spec.js:276`, with rail continuity at line 313 |

## Screenshots

Captured the fixtures in Chromium and rendered the corresponding HTML mockups at the same viewport sizes for comparison.

| Capture | Mockup | Comparison |
|---|---|---|
| [R4b-desktop-standard.png](R4b-desktop-standard.png), 1280 × 800 | [Desktop v2](../artifacts/mockup-agents-desktop-v2.html) | The lead cards stay in one row. The current subtree moves below the Mapper and its worker columns sit farther left, as in the approved offset layout. The fixture uses different account and agent labels and opens with an unselected details panel. |
| [R4b-desktop-dense.png](R4b-desktop-dense.png), 1280 × 800 | [Desktop v2](../artifacts/mockup-agents-desktop-v2.html) | The extra earlier subtree and connector detour extend the tree vertically. The capture uses Fit at 67% to show every card. The assertions run at the initial zoom and scroll to each card. |
| [R4b-phone.png](R4b-phone.png), 390 × 844 | [Phone v2](../artifacts/mockup-agents-phone-v2.html) | The current lead joins the child rail, and the Reviewer fits within the viewport. The header, fixture labels and card spacing differ. The recapture is byte-identical to the existing tracked PNG. |

## Choices

- `viewer/pages/agents.js` includes the child rail's span and the space above the child row in route detection because the 8 px clearance can leave a rail above an unrelated card.
- `viewer/pages/agents.js` measures the rail's vertical reach from the computed child padding and puts the detour at least 4 px to the right of the drop point when the rail alone is blocked.
- `viewer/test/app-views.spec.js` identifies connectors by endpoint session in failure output and frames the dense screenshot with the existing Fit control and a scroll adjustment.

## Mutation checks

Each command below exited 1 at the intended assertion. The temporary product mutations were restored before the screenshot run and full validation.

Clearing the collision offsets caused the centre of `old2` to hit the `sub3` title.

`npm --prefix viewer run test:browser -- test/app-views.spec.js --project=chromium -g 'desktop .*dense succession'`

```text
exit 1
> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js --project=chromium -g desktop .*dense succession


Running 1 test using 1 worker

(node:4127338) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✘  1 [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (509ms)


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

  1 failed
    [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors
```

Lowering and extending the first worker rail into its sibling card detected `w21 → w22` and `w31 → w32` crossings within their respective positions.

`npm --prefix viewer run test:browser -- test/app-views.spec.js --project=chromium -g 'desktop .*dense succession'`

```text
exit 1
> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js --project=chromium -g desktop .*dense succession


Running 1 test using 1 worker

(node:4125531) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✘  1 [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (1.3s)


  1) [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors

    Error: expect(received).toEqual(expected) // deep equality

    - Expected  -  1
    + Received  + 12

    - Array []
    + Array [
    +   Object {
    +     "card": "w22",
    +     "connector": "w21",
    +     "pseudo": "::after",
    +   },
    +   Object {
    +     "card": "w32",
    +     "connector": "w31",
    +     "pseudo": "::after",
    +   },
    + ]

      399 |         }));
      400 |       }
    > 401 |       expect(crossing).toEqual([]);
          |                        ^
      402 |       if (process.env.SUCCESSION_SCREENSHOTS && test.info().project.name === 'chromium') { await page.locator('.agents-tree').evaluate(el => { el.scrollTop = 0; }); await page.screenshot({ path: '../docs/plans/lead-account-succession/reports/R4b-desktop-dense.png' }); }
      403 |     });
      404 |
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:401:24

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-chromium/error-context.md

    Error Context: test-results/app-views-desktop-dense-su-ce306-rlap-or-obstruct-connectors-chromium/error-context.md

  1 failed
    [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors
```

Reading the live label for a superseded lead displayed `Renamed account` where the test expects `First`.

`npm --prefix viewer run test:browser -- test/app-views.spec.js --project=chromium -g 'desktop .*succession chain'`

```text
exit 1
> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js --project=chromium -g desktop .*succession chain


Running 1 test using 1 worker

(node:4121185) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✘  1 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (5.8s)


  1) [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation

    Error: expect(locator).toContainText(expected) failed

    Locator: locator('.agents-side')
    Expected substring: "Account: First"
    Received string:    "‹ Alphalead SupersededLead 1Account: Renamed accountSupersededLLeadFilesShellWebHelpersThinkingThicker line: used more · Ring around the middle: how full its memory is · Dotted line: its last few movesLatestNothing yet."
    Timeout: 5000ms

    Call log:
      - Expect "toContainText" with timeout 5000ms
      - waiting for locator('.agents-side')
        14 × locator resolved to <aside id="agents-side" data-agent="one" class="agents-side">…</aside>
           - unexpected value "‹ Alphalead SupersededLead 1Account: Renamed accountSupersededLLeadFilesShellWebHelpersThinkingThicker line: used more · Ring around the middle: how full its memory is · Dotted line: its last few movesLatestNothing yet."


      350 |         await page.locator('[data-session="one"]').click();
      351 |         await expect(page.locator('.agents-side')).toContainText('Superseded');
    > 352 |         await expect(page.locator('.agents-side')).toContainText('Account: First');
          |                                                    ^
      353 |       }
      354 |     });
      355 |
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:352:52

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

  1 failed
    [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation
```

Adding a 10 px margin after the phone connector produced a 9 px measured gap against the 1 px tolerance.

`npm --prefix viewer run test:browser -- test/app-views.spec.js --project=chromium -g 'phone .*succession chain'`

```text
exit 1
> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js --project=chromium -g phone .*succession chain


Running 1 test using 1 worker

(node:4124195) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✘  1 [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (416ms)


  1) [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation

    Error: expect(received).toBeLessThanOrEqual(expected)

    Expected: <= 1
    Received:    9

      311 |       } else {
      312 |         const connector = await page.locator('.agents-succession-children').evaluate(el => { const pseudo = getComputedStyle(el, '::before'), rail = el.querySelector('.agents-children:not(.phone-hidden)').getBoundingClientRect(), rect = el.getBoundingClientRect(); return { bottom: rect.top + parseFloat(pseudo.height) + parseFloat(pseudo.borderTopWidth), top: rail.top }; });
    > 313 |         expect(Math.abs(connector.bottom - connector.top)).toBeLessThanOrEqual(1);
          |                                                            ^
      314 |         const box = await page.locator('[data-session="reviewer"]').boundingBox();
      315 |         expect(box.y).toBeGreaterThanOrEqual(0);
      316 |         expect(box.y + box.height).toBeLessThanOrEqual(844);
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w24/viewer/test/app-views.spec.js:313:60

    Error Context: test-results/app-views-phone-succession-af195-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-phone-succession-af195-itions-and-phone-navigation-chromium/error-context.md

  1 failed
    [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation
```

## Validation

The first full browser invocation ended with SIGTERM after test 149 of 204 had reported. It had no Playwright summary. The repeat used the same command in an independent process.

```text
exit 143 (command session)
  ✓  141 [chromium] › test/app-views.spec.js:1289:7 › desktop › terminal aborts a queued paste after network failure (624ms)
  ✓  140 [firefox] › test/app-views.spec.js:735:5 › desktop › live restart confirms before posting, cancels cleanly, and prevents repeat submission (732ms)
  ✓  142 [chromium] › test/app-views.spec.js:1306:5 › desktop › the terminal shows the pane and sends typed keys without an extra Enter (1.1s)
  ✓  144 [chromium] › test/app-views.spec.js:1324:5 › desktop › a typed semicolon is sent as backslash-semicolon, one argument (365ms)
  -  145 [chromium] › test/app-views.spec.js:1336:5 › desktop › the key row sends Esc, Tab, Ctrl-C and arrows on a small screen
  ✓  146 [chromium] › test/app-views.spec.js:1350:5 › desktop › terminal back link returns to the thread when opened from a thread, else Agents (403ms)
  ✓  147 [chromium] › test/app-views.spec.js:1367:1 › old Features URLs redirect to Projects preserving the query (231ms)
  ✓  148 [chromium] › test/app-views.spec.js:1384:1 › Projects uses a stacked sidebar at 700px and a compact selector on phones (176ms)
  ✓  149 [chromium] › test/app-views.spec.js:1395:1 › catalog uses the hub key and distinguishes same-name paths on desktop and phone (202ms)
  ✓  143 [firefox] › test/app-views.spec.js:785:5 › desktop › live restart selects waiting replacement after pending poll and retries lost POST by same attempt (8.6s)
```

### `node --test viewer/test/app-agents.test.js`

```text
exit 0
ok 9 - tree handles old leads, orphans, ordering, exclusions and cycles
  ---
  duration_ms: 0.45897
  type: 'test'
  ...
# Subtest: agents reads stage from worktree or saved status without one
ok 10 - agents reads stage from worktree or saved status without one
  ---
  duration_ms: 12.185552
  type: 'test'
  ...
# Subtest: review rounds use latest fixing or clean card including replaced cards
ok 11 - review rounds use latest fixing or clean card including replaced cards
  ---
  duration_ms: 0.351544
  type: 'test'
  ...
# Subtest: review reports and finished timestamps use the newest result
ok 12 - review reports and finished timestamps use the newest result
  ---
  duration_ms: 0.454581
  type: 'test'
  ...
# Subtest: agents carry the account name and the latest move, with removed accounts named as such
ok 13 - agents carry the account name and the latest move, with removed accounts named as such
  ---
  duration_ms: 0.390058
  type: 'test'
  ...
# Subtest: archived packages with leads remain in the agents payload
ok 14 - archived packages with leads remain in the agents payload
  ---
  duration_ms: 1.166857
  type: 'test'
  ...
# Subtest: merged cards do not make the lead need the user
ok 15 - merged cards do not make the lead need the user
  ---
  duration_ms: 0.210584
  type: 'test'
  ...
# Subtest: agents expose verified and merged stages and null for unopened package items
ok 16 - agents expose verified and merged stages and null for unopened package items
  ---
  duration_ms: 0.647883
  type: 'test'
  ...
# Subtest: compacted sessions preserve has_brief, fallback display_title and hide private brief fields
ok 17 - compacted sessions preserve has_brief, fallback display_title and hide private brief fields
  ---
  duration_ms: 0.845932
  type: 'test'
  ...
# Subtest: agents expose restart_eligible and redacted restart outcome for live root leads
ok 18 - agents expose restart_eligible and redacted restart outcome for live root leads
  ---
  duration_ms: 0.560464
  type: 'test'
  ...
# Subtest: agents expose bounded public restart_history alongside latest restart outcome
ok 19 - agents expose bounded public restart_history alongside latest restart outcome
  ---
  duration_ms: 0.20345
  type: 'test'
  ...
# Subtest: succession positions preserve handoffs, restart attribution and compact projection
ok 20 - succession positions preserve handoffs, restart attribution and compact projection
  ---
  duration_ms: 2.18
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
# duration_ms 114.656161
```

### `npm --prefix viewer run test:browser -- test/app-views.spec.js`

```text
exit 0
  ✓  125 [firefox] › test/app-views.spec.js:521:5 › desktop › agent tree keeps selection and shows agent details (18.0s)
  ✓  129 [chromium] › test/app-views.spec.js:999:5 › desktop › live restart reconciles pending outcome after reload, ignores unrelated attempt, and retries lost POST with same identity (7.8s)
  ✓  130 [firefox] › test/app-views.spec.js:589:5 › desktop › activity, memory and question paths render from the agents API (2.7s)
  ✓  132 [firefox] › test/app-views.spec.js:640:7 › desktop › real agents payload renders direct question trail (440ms)
  ✓  133 [firefox] › test/app-views.spec.js:640:7 › desktop › real agents payload renders relayed question trail (355ms)
  ✓  134 [firefox] › test/app-views.spec.js:665:5 › desktop › activity handles timing, memory and waiting variations (1.2s)
  ✓  135 [firefox] › test/app-views.spec.js:696:5 › desktop › live restart button appears only for eligible root leads including getting-ready leads (1.6s)
  ✓  131 [chromium] › test/app-views.spec.js:1084:5 › desktop › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome (5.6s)
  ✓  137 [chromium] › test/app-views.spec.js:1229:5 › desktop › sessions URL redirects to Agents (162ms)
  ✓  138 [chromium] › test/app-views.spec.js:1234:5 › desktop › the New thread screen offers found repositories and earlier projects (236ms)
  ✓  136 [firefox] › test/app-views.spec.js:739:5 › desktop › live restart confirms before posting, cancels cleanly, and prevents repeat submission (758ms)
  ✓  139 [chromium] › test/app-views.spec.js:1256:5 › desktop › view only blocks input and typing discards mouse and queued paste (3.5s)
  ✓  141 [chromium] › test/app-views.spec.js:1293:7 › desktop › terminal aborts a queued paste after http failure (614ms)
  ✓  142 [chromium] › test/app-views.spec.js:1293:7 › desktop › terminal aborts a queued paste after network failure (628ms)
  ✓  143 [chromium] › test/app-views.spec.js:1310:5 › desktop › the terminal shows the pane and sends typed keys without an extra Enter (1.0s)
  ✓  144 [chromium] › test/app-views.spec.js:1328:5 › desktop › a typed semicolon is sent as backslash-semicolon, one argument (379ms)
  -  145 [chromium] › test/app-views.spec.js:1340:5 › desktop › the key row sends Esc, Tab, Ctrl-C and arrows on a small screen
  ✓  146 [chromium] › test/app-views.spec.js:1354:5 › desktop › terminal back link returns to the thread when opened from a thread, else Agents (479ms)
  ✓  147 [chromium] › test/app-views.spec.js:1371:1 › old Features URLs redirect to Projects preserving the query (233ms)
  ✓  148 [chromium] › test/app-views.spec.js:1388:1 › Projects uses a stacked sidebar at 700px and a compact selector on phones (177ms)
  ✓  149 [chromium] › test/app-views.spec.js:1399:1 › catalog uses the hub key and distinguishes same-name paths on desktop and phone (207ms)
  ✓  140 [firefox] › test/app-views.spec.js:789:5 › desktop › live restart selects waiting replacement after pending poll and retries lost POST by same attempt (9.2s)
  ✓  151 [firefox] › test/app-views.spec.js:867:5 › desktop › live restart respects user selection changes while pending (715ms)
  ✓  152 [firefox] › test/app-views.spec.js:901:5 › desktop › live restart keeps failure and recovery link visible across refresh and refreshes on stale 409 (6.3s)
  ✓  153 [firefox] › test/app-views.spec.js:953:5 › desktop › live restart preserves failure and recovery link across reload and ignores another tab failure (946ms)
  ✓  150 [chromium] › test/app-views.spec.js:1415:1 › a discovery-only selection and its tool draft survive disconnect and reconnect (11.3s)
  ✓  155 [chromium] › test/app-views.spec.js:1435:1 › discovery refresh rejects superseded results and retries failures (633ms)
  ✓  156 [chromium] › test/app-views.spec.js:1471:1 › settings snapshots reconcile saved projects in revision order (510ms)
  ✓  157 [chromium] › test/app-views.spec.js:1500:1 › a sidebar selection made during a sessions failure normalizes when the hub returns (283ms)
  ✓  158 [chromium] › test/app-views.spec.js:1524:1 › Projects sidebar merges entries that differ only by a trailing slash (151ms)
  ✓  159 [chromium] › test/app-views.spec.js:1538:1 › Threads page picks the first project lead when duplicate path spellings exist (149ms)
  ✓  160 [chromium] › test/app-views.spec.js:1605:3 › feature pipeline › sparse desktop rail preserves 9 canonical stages, compact empty stops, links, cues and scope metadata (241ms)
  ✓  161 [chromium] › test/app-views.spec.js:1672:3 › feature pipeline › empty scope shows empty message once without rail, and delayed selected-project index hides empty until ready (325ms)
  ✓  162 [chromium] › test/app-views.spec.js:1719:3 › feature pipeline › preview limits, boundary, and keyboard expand/collapse keep other stages independent (206ms)
  ✓  163 [chromium] › test/app-views.spec.js:1781:3 › feature pipeline › scope switching isolates expansions for All projects and selected projects and restores on return (378ms)
  ✓  164 [chromium] › test/app-views.spec.js:1817:3 › feature pipeline › open-stage live refresh preserves or falls back focus, retains expansion across cap, and does not steal outside focus (280ms)
  ✓  165 [chromium] › test/app-views.spec.js:1877:3 › feature pipeline › narrow desktop rail never wraps, scrolls to trailing empty stops via keyboard, operates heading-edge overflow controls, and focuses heading when last thread polls out (2.7s)
  ✓  166 [chromium] › test/app-views.spec.js:2045:3 › Agents sidebar collapse › fresh desktop open, independent toggles, divider/outer hover, keyboard, selection preservation, and reload independence (1.7s)
  ✓  167 [chromium] › test/app-views.spec.js:2166:3 › Agents sidebar collapse › narrow breakpoint 900/899 preserves saved state and updates tree zoom/controls immediately before next poll (883ms)
  ✓  154 [firefox] › test/app-views.spec.js:999:5 › desktop › live restart reconciles pending outcome after reload, ignores unrelated attempt, and retries lost POST with same identity (10.4s)
  ✓  168 [chromium] › test/app-views.spec.js:2232:3 › Agents sidebar collapse › toggle focus and visibility survive a refreshed existing tree (5.1s)
  ✓  170 [chromium] › test/app-views.spec.js:2252:3 › Agents sidebar collapse › archived-only no-tree shows lead list with tabs hidden, then reapplies saved state on archived package selection (235ms)
  ✓  171 [chromium] › test/app-views.spec.js:2287:3 › Agents sidebar collapse › terminal alignment, tall dock bounds across viewport resize and reload, and fullscreen tab hiding (2.8s)
  ✓  169 [firefox] › test/app-views.spec.js:1084:5 › desktop › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome (11.6s)
  ✓  173 [firefox] › test/app-views.spec.js:1229:5 › desktop › sessions URL redirects to Agents (328ms)
  ✓  174 [firefox] › test/app-views.spec.js:1234:5 › desktop › the New thread screen offers found repositories and earlier projects (382ms)
  ✓  175 [firefox] › test/app-views.spec.js:1256:5 › desktop › view only blocks input and typing discards mouse and queued paste (3.9s)
  ✓  176 [firefox] › test/app-views.spec.js:1293:7 › desktop › terminal aborts a queued paste after http failure (832ms)
  ✓  177 [firefox] › test/app-views.spec.js:1293:7 › desktop › terminal aborts a queued paste after network failure (834ms)
  ✓  178 [firefox] › test/app-views.spec.js:1310:5 › desktop › the terminal shows the pane and sends typed keys without an extra Enter (1.3s)
  ✓  179 [firefox] › test/app-views.spec.js:1328:5 › desktop › a typed semicolon is sent as backslash-semicolon, one argument (548ms)
  -  180 [firefox] › test/app-views.spec.js:1340:5 › desktop › the key row sends Esc, Tab, Ctrl-C and arrows on a small screen
  ✓  181 [firefox] › test/app-views.spec.js:1354:5 › desktop › terminal back link returns to the thread when opened from a thread, else Agents (3.1s)
  ✓  182 [firefox] › test/app-views.spec.js:1371:1 › old Features URLs redirect to Projects preserving the query (454ms)
  ✓  183 [firefox] › test/app-views.spec.js:1388:1 › Projects uses a stacked sidebar at 700px and a compact selector on phones (354ms)
  ✓  184 [firefox] › test/app-views.spec.js:1399:1 › catalog uses the hub key and distinguishes same-name paths on desktop and phone (399ms)
  ✓  172 [chromium] › test/app-views.spec.js:2399:3 › Agents sidebar collapse › package selection with closed details replaces agent selection, updates on poll, and keeps tree reachable on narrow default lead (20.2s)
  ✓  186 [chromium] › test/app-views.spec.js:2457:3 › Agents sidebar collapse › wide touch-only reveal, hit-testing, touch activation, and reduced motion (389ms)
  ✓  185 [firefox] › test/app-views.spec.js:1415:1 › a discovery-only selection and its tool draft survive disconnect and reconnect (11.7s)
  ✓  187 [firefox] › test/app-views.spec.js:1435:1 › discovery refresh rejects superseded results and retries failures (756ms)
  ✓  188 [firefox] › test/app-views.spec.js:1471:1 › settings snapshots reconcile saved projects in revision order (711ms)
  ✓  189 [firefox] › test/app-views.spec.js:1500:1 › a sidebar selection made during a sessions failure normalizes when the hub returns (590ms)
  ✓  190 [firefox] › test/app-views.spec.js:1524:1 › Projects sidebar merges entries that differ only by a trailing slash (381ms)
  ✓  191 [firefox] › test/app-views.spec.js:1538:1 › Threads page picks the first project lead when duplicate path spellings exist (356ms)
  ✓  192 [firefox] › test/app-views.spec.js:1605:3 › feature pipeline › sparse desktop rail preserves 9 canonical stages, compact empty stops, links, cues and scope metadata (3.1s)
  ✓  193 [firefox] › test/app-views.spec.js:1672:3 › feature pipeline › empty scope shows empty message once without rail, and delayed selected-project index hides empty until ready (720ms)
  ✓  194 [firefox] › test/app-views.spec.js:1719:3 › feature pipeline › preview limits, boundary, and keyboard expand/collapse keep other stages independent (493ms)
  ✓  195 [firefox] › test/app-views.spec.js:1781:3 › feature pipeline › scope switching isolates expansions for All projects and selected projects and restores on return (818ms)
  ✓  196 [firefox] › test/app-views.spec.js:1817:3 › feature pipeline › open-stage live refresh preserves or falls back focus, retains expansion across cap, and does not steal outside focus (624ms)
  ✓  197 [firefox] › test/app-views.spec.js:1877:3 › feature pipeline › narrow desktop rail never wraps, scrolls to trailing empty stops via keyboard, operates heading-edge overflow controls, and focuses heading when last thread polls out (3.0s)
  ✓  198 [firefox] › test/app-views.spec.js:2045:3 › Agents sidebar collapse › fresh desktop open, independent toggles, divider/outer hover, keyboard, selection preservation, and reload independence (2.0s)
  ✓  199 [firefox] › test/app-views.spec.js:2166:3 › Agents sidebar collapse › narrow breakpoint 900/899 preserves saved state and updates tree zoom/controls immediately before next poll (1.4s)
  ✓  200 [firefox] › test/app-views.spec.js:2232:3 › Agents sidebar collapse › toggle focus and visibility survive a refreshed existing tree (5.4s)
  ✓  201 [firefox] › test/app-views.spec.js:2252:3 › Agents sidebar collapse › archived-only no-tree shows lead list with tabs hidden, then reapplies saved state on archived package selection (501ms)
  ✓  202 [firefox] › test/app-views.spec.js:2287:3 › Agents sidebar collapse › terminal alignment, tall dock bounds across viewport resize and reload, and fullscreen tab hiding (6.8s)
  ✓  203 [firefox] › test/app-views.spec.js:2399:3 › Agents sidebar collapse › package selection with closed details replaces agent selection, updates on poll, and keeps tree reachable on narrow default lead (20.8s)
  ✓  204 [firefox] › test/app-views.spec.js:2457:3 › Agents sidebar collapse › wide touch-only reveal, hit-testing, touch activation, and reduced motion (762ms)

  30 skipped
  174 passed (4.4m)
```

### `SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js -g succession`

```text
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js -g succession


Running 8 tests using 2 workers

(node:4152649) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:4152651) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  2 [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (847ms)
  -  3 [chromium] › test/app-views.spec.js:356:5 › phone › dense succession children do not overlap or obstruct connectors
  ✓  4 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (1.4s)
  ✓  1 [firefox] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (2.7s)
  -  6 [firefox] › test/app-views.spec.js:356:5 › phone › dense succession children do not overlap or obstruct connectors
  ✓  5 [chromium] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (1.5s)
  ✓  7 [firefox] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (1.2s)
  ✓  8 [firefox] › test/app-views.spec.js:356:5 › desktop › dense succession children do not overlap or obstruct connectors (1.8s)

  2 skipped
  6 passed (10.4s)
```

## Earlier attempts

### Attempt 2 — blocked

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

#### Choices

- `viewer/pages/agents.js`: pad the left edge to make earlier children horizontally reachable when they extend beyond the succession content.
- `viewer/pages/agents.js`: on collision, place the moved subtree 28 px below all earlier cards to make room for connector segments; route right of the rightmost intervening card with 4 px clearance.
- `viewer/test/app-views.spec.js`: report the hit element and coordinates on a failed centre hit, and check pseudo-element border segments against cards in other positions after scrolling each card.

#### Validation

The two required full validation commands were not run on attempt 2 because the standard gate failed twice and the brief requires stopping. Attempt 1's output is preserved below, and does not validate attempt 2.

##### Restart regression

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

##### Dense focused, first attempt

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

##### Dense focused after layout changes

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

##### Dense mutation: offsets disabled, then restored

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

##### Account mutation: live name substituted, then restored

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

##### Phone mutation: connector height changed, then restored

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


### Attempt 1 — blocked

Partial implementation: saved account in the details panel (`viewer/pages/agents.js:489`); per-position collision offsets and tentative connector routing (`viewer/pages/agents.js:394`, `viewer/pages/views.css:668`); phone connector (`viewer/pages/views.css:675`). These changes are not verified and must not be accepted as complete.

The dense browser fixture failed center hit testing in both focused and full runs; the two-failure rule stopped further iteration. Connector crossing assertions were added but have not been reached in the failed fixture. An accidental out-of-scope-variable reference in the restart panel caused the live restart failures in the full run; it was removed after the run started, but the final tree has not been retested. Mutation checks were not performed. The dense screenshot was not captured because the test fails before capture.

| Brief test | Test and location | Result |
|---|---|---|
| 1 dense fixture | `dense succession children do not overlap or obstruct connectors`, `viewer/test/app-views.spec.js:356` | Failed hit test; connector assertion not reached |
| 2 standard fixture | `succession chain shows account positions and phone navigation`, `viewer/test/app-views.spec.js:276` | Passed in focused run |
| 3 mutation | Dense fixture above | Not performed |
| Saved account and phone connector | Standard fixture above | Passed in focused run; not mutation checked |

Screenshots: `reports/R4b-desktop-standard.png` relates to `artifacts/mockup-agents-desktop-v2.html`; the current subtree sits lower and workers shift left. `reports/R4b-phone.png` relates to `artifacts/mockup-agents-phone-v2.html`; fixture content differs. The verifier's supplied mockup image paths were unavailable, so a fresh visual comparison was not completed.

#### Choices

- `viewer/pages/agents.js`: tentative connector detour passes to the right of blocking cards with 4px clearance.

#### Validation

##### `node --test viewer/test/app-agents.test.js`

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

##### `SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js`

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

##### `SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js -g succession`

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


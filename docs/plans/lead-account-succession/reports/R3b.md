# R3b — attempt 2

The prescribed right-aligned desktop succession layout now allocates left space before tree sizing (`viewer/pages/agents.js:392`, `viewer/pages/views.css:659`). The current card remains highlighted (`viewer/pages/agents.js:358`, `viewer/pages/views.css:644`), and succession child cards are compact on phone (`viewer/pages/views.css:672`). Attempt 1's session-name identity fixes remain for activity (`viewer/pages/agents.js:193`), side conversations and visibility (`viewer/pages/agents.js:305`), and Restart (`viewer/pages/agents.js:486` and `:497`).

The verifier-shaped fixture uses a finished Mapper on the first position and a Sub-lead with two workers plus Reviewer on the current position. On desktop the test opens Show finished; on phone it leaves that toggle closed, since Mapper belongs to the hidden first position. The side conversation is tested first, then removed before the layout checks so the screenshot matches the specified tree. Browser responses serialize the two copies of the lead session independently.

| Test | Test name and assertion |
|---|---|
| 1 Restart | `succession chain shows account positions and phone navigation`, `viewer/test/app-views.spec.js:319` |
| 2 Side conversations | Same test, `viewer/test/app-views.spec.js:285` |
| 3 Activity starter | Same test, `viewer/test/app-views.spec.js:320` |
| 4 Desktop child bounds and 100% | Same test, `viewer/test/app-views.spec.js:293` |
| 5 Phone Reviewer viewport bounds | Same test, `viewer/test/app-views.spec.js:311` |
| 6 Unselected current accent | Same test, `viewer/test/app-views.spec.js:289` |

All six assertions were mutation-checked with Chromium and each deliberate regression exited 1 at its corresponding assertion, then the original was restored: object identity for Restart (button absent), object identity for asides (Side chat absent), object identity for activity (Lead rather than You), centered current branch (child right edge 1020 vs limit 893), increased phone padding (Reviewer bottom 964 vs 844), and removed accent border (color comparison false). Mutation 4 checks containment; mutation 1 checks Restart.

Screenshots at the specified sizes, captured using `SUCCESSION_SCREENSHOTS` with the fixture:

- `reports/R3b-desktop.png` against `artifacts/mockup-agents-desktop-v2.html`: all cards fit and are unobstructed at 100%. To resolve the overlap identified after the first capture, the current subtree is lower than in the mockup; the lead row and ownership remain unchanged. The fixture's title, accounts and unselected side panel differ from the mockup.
- `reports/R3b-phone.png` against `artifacts/mockup-agents-phone-v2.html`: the whole Reviewer fits; text, account names, shell and unselected fixture differ from the mockup.

## Follow-up: finished Mapper overlap

**Lead decision:** Show finished must keep the Mapper and Sub-lead separately visible, readable and clickable; the earlier instruction to accept their overlap is replaced. On desktop, `viewer/pages/agents.js:392` detects intersections between earlier-position children and the current subtree, then lowers the current subtree just enough to clear the earlier children. `viewer/pages/views.css:665` shortens connector gaps only when that adjustment is needed, keeping the specified fixture inside the tree at 100%. The current row's connector stretches with the offset. The screenshot shows the resulting layout.

The existing desktop succession test now checks pairwise non-intersection and center-point hit testing for every visible child (`viewer/test/app-views.spec.js:304`). With the overlap adjustment deliberately disabled, the non-intersection assertion failed (exit 1); with child pointer events deliberately disabled, the hit test failed (exit 1). Both mutations were restored before validation.

## Choices

- `viewer/test/app-views.spec.js`: test the side conversation before removing it from the screenshot fixture, to keep the layout fixture aligned with the mockup.
- `viewer/test/app-views.spec.js`: reveal the finished Mapper on desktop; on phone leave it hidden while viewing positions 2–3.
- `viewer/pages/agents.js`: when earlier children overlap the current subtree, leave an 8px vertical clearance and preserve the lead row.

## Follow-up validation

### `node --test viewer/test/app-agents.test.js`

```text
exit 0
ok 9 - tree handles old leads, orphans, ordering, exclusions and cycles
  ---
  duration_ms: 0.51184
  type: 'test'
  ...
# Subtest: agents reads stage from worktree or saved status without one
ok 10 - agents reads stage from worktree or saved status without one
  ---
  duration_ms: 22.495227
  type: 'test'
  ...
# Subtest: review rounds use latest fixing or clean card including replaced cards
ok 11 - review rounds use latest fixing or clean card including replaced cards
  ---
  duration_ms: 0.793249
  type: 'test'
  ...
# Subtest: review reports and finished timestamps use the newest result
ok 12 - review reports and finished timestamps use the newest result
  ---
  duration_ms: 0.95553
  type: 'test'
  ...
# Subtest: agents carry the account name and the latest move, with removed accounts named as such
ok 13 - agents carry the account name and the latest move, with removed accounts named as such
  ---
  duration_ms: 0.79874
  type: 'test'
  ...
# Subtest: archived packages with leads remain in the agents payload
ok 14 - archived packages with leads remain in the agents payload
  ---
  duration_ms: 1.626725
  type: 'test'
  ...
# Subtest: merged cards do not make the lead need the user
ok 15 - merged cards do not make the lead need the user
  ---
  duration_ms: 0.337135
  type: 'test'
  ...
# Subtest: agents expose verified and merged stages and null for unopened package items
ok 16 - agents expose verified and merged stages and null for unopened package items
  ---
  duration_ms: 0.967563
  type: 'test'
  ...
# Subtest: compacted sessions preserve has_brief, fallback display_title and hide private brief fields
ok 17 - compacted sessions preserve has_brief, fallback display_title and hide private brief fields
  ---
  duration_ms: 1.623359
  type: 'test'
  ...
# Subtest: agents expose restart_eligible and redacted restart outcome for live root leads
ok 18 - agents expose restart_eligible and redacted restart outcome for live root leads
  ---
  duration_ms: 0.932576
  type: 'test'
  ...
# Subtest: agents expose bounded public restart_history alongside latest restart outcome
ok 19 - agents expose bounded public restart_history alongside latest restart outcome
  ---
  duration_ms: 0.380338
  type: 'test'
  ...
# Subtest: succession positions preserve handoffs, restart attribution and compact projection
ok 20 - succession positions preserve handoffs, restart attribution and compact projection
  ---
  duration_ms: 3.388249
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
# duration_ms 191.889652
```

### `SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js --grep "succession chain"`

```text
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js --grep succession chain


Running 4 tests using 2 workers

(node:3518027) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:3518016) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  1 [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (1.3s)
  ✓  3 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (2.0s)
  ✓  2 [firefox] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (3.3s)
  ✓  4 [firefox] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (2.3s)

  4 passed (12.3s)
```

### `Overlap mutation: npm --prefix viewer run test:browser -- test/app-views.spec.js --project=chromium --grep "desktop .*succession chain"`

```text
exit 1

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js --project=chromium --grep desktop .*succession chain


Running 1 test using 1 worker

(node:3527647) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✘  1 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (785ms)


  1) [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation

    Error: expect(received).toBe(expected) // Object.is equality

    Expected: true
    Received: false

      304 |         for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
      305 |           const a = await cards[i].boundingBox(), b = await cards[j].boundingBox();
    > 306 |           expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
          |                                                                                                                  ^
      307 |         }
      308 |         for (const card of cards) expect(await card.evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.agents-box') === el; })).toBe(true);
      309 |       } else {
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:306:114

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

  1 failed
    [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation
```

### `Hit-test mutation: npm --prefix viewer run test:browser -- test/app-views.spec.js --project=chromium --grep "desktop .*succession chain"`

```text
exit 1

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js --project=chromium --grep desktop .*succession chain


Running 1 test using 1 worker

(node:3534439) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✘  1 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (879ms)


  1) [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation

    Error: expect(received).toBe(expected) // Object.is equality

    Expected: true
    Received: false

      306 |           expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
      307 |         }
    > 308 |         for (const card of cards) expect(await card.evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.agents-box') === el; })).toBe(true);
          |                                                                                                                                                                                                                             ^
      309 |       } else {
      310 |         const box = await page.locator('[data-session="reviewer"]').boundingBox();
      311 |         expect(box.y).toBeGreaterThanOrEqual(0);
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:308:221

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

  1 failed
    [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation
```

The exact full browser command began before the final horizontal-overflow assertion was added. The final focused run below covers that assertion in both browsers; adding a distant overflowing element made it fail (907px overflow), and the mutation was restored.

### `npm --prefix viewer run test:browser -- test/app-views.spec.js`

```text
exit 0
  ✓  123 [chromium] › test/app-views.spec.js:938:5 › desktop › live restart reconciles pending outcome after reload, ignores unrelated attempt, and retries lost POST with same identity (8.0s)
  ✓  126 [chromium] › test/app-views.spec.js:1023:5 › desktop › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome (5.6s)
  ✓  127 [chromium] › test/app-views.spec.js:1168:5 › desktop › sessions URL redirects to Agents (161ms)
  ✓  128 [chromium] › test/app-views.spec.js:1173:5 › desktop › the New thread screen offers found repositories and earlier projects (237ms)
  ✓  129 [chromium] › test/app-views.spec.js:1195:5 › desktop › view only blocks input and typing discards mouse and queued paste (3.6s)
  ✓  130 [chromium] › test/app-views.spec.js:1232:7 › desktop › terminal aborts a queued paste after http failure (648ms)
  ✓  131 [chromium] › test/app-views.spec.js:1232:7 › desktop › terminal aborts a queued paste after network failure (624ms)
  ✓  132 [chromium] › test/app-views.spec.js:1249:5 › desktop › the terminal shows the pane and sends typed keys without an extra Enter (1.1s)
  ✓  125 [firefox] › test/app-views.spec.js:460:5 › desktop › agent tree keeps selection and shows agent details (18.2s)
  ✓  133 [chromium] › test/app-views.spec.js:1267:5 › desktop › a typed semicolon is sent as backslash-semicolon, one argument (387ms)
  -  135 [chromium] › test/app-views.spec.js:1279:5 › desktop › the key row sends Esc, Tab, Ctrl-C and arrows on a small screen
  ✓  136 [chromium] › test/app-views.spec.js:1293:5 › desktop › terminal back link returns to the thread when opened from a thread, else Agents (404ms)
  ✓  137 [chromium] › test/app-views.spec.js:1310:1 › old Features URLs redirect to Projects preserving the query (240ms)
  ✓  138 [chromium] › test/app-views.spec.js:1327:1 › Projects uses a stacked sidebar at 700px and a compact selector on phones (167ms)
  ✓  139 [chromium] › test/app-views.spec.js:1338:1 › catalog uses the hub key and distinguishes same-name paths on desktop and phone (197ms)
  ✓  134 [firefox] › test/app-views.spec.js:528:5 › desktop › activity, memory and question paths render from the agents API (1.5s)
  ✓  141 [firefox] › test/app-views.spec.js:579:7 › desktop › real agents payload renders direct question trail (371ms)
  ✓  142 [firefox] › test/app-views.spec.js:579:7 › desktop › real agents payload renders relayed question trail (2.1s)
  ✓  143 [firefox] › test/app-views.spec.js:604:5 › desktop › activity handles timing, memory and waiting variations (1.6s)
  ✓  144 [firefox] › test/app-views.spec.js:635:5 › desktop › live restart button appears only for eligible root leads including getting-ready leads (1.7s)
  ✓  145 [firefox] › test/app-views.spec.js:678:5 › desktop › live restart confirms before posting, cancels cleanly, and prevents repeat submission (698ms)
  ✓  140 [chromium] › test/app-views.spec.js:1354:1 › a discovery-only selection and its tool draft survive disconnect and reconnect (11.3s)
  ✓  147 [chromium] › test/app-views.spec.js:1374:1 › discovery refresh rejects superseded results and retries failures (649ms)
  ✓  148 [chromium] › test/app-views.spec.js:1410:1 › settings snapshots reconcile saved projects in revision order (511ms)
  ✓  149 [chromium] › test/app-views.spec.js:1439:1 › a sidebar selection made during a sessions failure normalizes when the hub returns (284ms)
  ✓  150 [chromium] › test/app-views.spec.js:1463:1 › Projects sidebar merges entries that differ only by a trailing slash (155ms)
  ✓  151 [chromium] › test/app-views.spec.js:1477:1 › Threads page picks the first project lead when duplicate path spellings exist (141ms)
  ✓  152 [chromium] › test/app-views.spec.js:1544:3 › feature pipeline › sparse desktop rail preserves 9 canonical stages, compact empty stops, links, cues and scope metadata (239ms)
  ✓  153 [chromium] › test/app-views.spec.js:1611:3 › feature pipeline › empty scope shows empty message once without rail, and delayed selected-project index hides empty until ready (336ms)
  ✓  154 [chromium] › test/app-views.spec.js:1658:3 › feature pipeline › preview limits, boundary, and keyboard expand/collapse keep other stages independent (214ms)
  ✓  155 [chromium] › test/app-views.spec.js:1720:3 › feature pipeline › scope switching isolates expansions for All projects and selected projects and restores on return (395ms)
  ✓  156 [chromium] › test/app-views.spec.js:1756:3 › feature pipeline › open-stage live refresh preserves or falls back focus, retains expansion across cap, and does not steal outside focus (415ms)
  ✓  146 [firefox] › test/app-views.spec.js:728:5 › desktop › live restart selects waiting replacement after pending poll and retries lost POST by same attempt (8.6s)
  ✓  158 [firefox] › test/app-views.spec.js:806:5 › desktop › live restart respects user selection changes while pending (677ms)
  ✓  157 [chromium] › test/app-views.spec.js:1816:3 › feature pipeline › narrow desktop rail never wraps, scrolls to trailing empty stops via keyboard, operates heading-edge overflow controls, and focuses heading when last thread polls out (2.7s)
  ✓  160 [chromium] › test/app-views.spec.js:1984:3 › Agents sidebar collapse › fresh desktop open, independent toggles, divider/outer hover, keyboard, selection preservation, and reload independence (1.7s)
  ✓  161 [chromium] › test/app-views.spec.js:2105:3 › Agents sidebar collapse › narrow breakpoint 900/899 preserves saved state and updates tree zoom/controls immediately before next poll (896ms)
  ✓  159 [firefox] › test/app-views.spec.js:840:5 › desktop › live restart keeps failure and recovery link visible across refresh and refreshes on stale 409 (6.4s)
  ✓  163 [firefox] › test/app-views.spec.js:892:5 › desktop › live restart preserves failure and recovery link across reload and ignores another tab failure (1.0s)
  ✓  162 [chromium] › test/app-views.spec.js:2171:3 › Agents sidebar collapse › toggle focus and visibility survive a refreshed existing tree (5.2s)
  ✓  165 [chromium] › test/app-views.spec.js:2191:3 › Agents sidebar collapse › archived-only no-tree shows lead list with tabs hidden, then reapplies saved state on archived package selection (246ms)
  ✓  166 [chromium] › test/app-views.spec.js:2226:3 › Agents sidebar collapse › terminal alignment, tall dock bounds across viewport resize and reload, and fullscreen tab hiding (2.8s)
  ✓  164 [firefox] › test/app-views.spec.js:938:5 › desktop › live restart reconciles pending outcome after reload, ignores unrelated attempt, and retries lost POST with same identity (8.4s)
  ✓  168 [firefox] › test/app-views.spec.js:1023:5 › desktop › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome (11.4s)
  ✓  169 [firefox] › test/app-views.spec.js:1168:5 › desktop › sessions URL redirects to Agents (2.2s)
  ✓  170 [firefox] › test/app-views.spec.js:1173:5 › desktop › the New thread screen offers found repositories and earlier projects (491ms)
  ✓  167 [chromium] › test/app-views.spec.js:2338:3 › Agents sidebar collapse › package selection with closed details replaces agent selection, updates on poll, and keeps tree reachable on narrow default lead (20.3s)
  ✓  172 [chromium] › test/app-views.spec.js:2396:3 › Agents sidebar collapse › wide touch-only reveal, hit-testing, touch activation, and reduced motion (405ms)
  ✓  171 [firefox] › test/app-views.spec.js:1195:5 › desktop › view only blocks input and typing discards mouse and queued paste (3.9s)
  ✓  173 [firefox] › test/app-views.spec.js:1232:7 › desktop › terminal aborts a queued paste after http failure (1.0s)
  ✓  174 [firefox] › test/app-views.spec.js:1232:7 › desktop › terminal aborts a queued paste after network failure (887ms)
  ✓  175 [firefox] › test/app-views.spec.js:1249:5 › desktop › the terminal shows the pane and sends typed keys without an extra Enter (1.4s)
  ✓  176 [firefox] › test/app-views.spec.js:1267:5 › desktop › a typed semicolon is sent as backslash-semicolon, one argument (599ms)
  -  177 [firefox] › test/app-views.spec.js:1279:5 › desktop › the key row sends Esc, Tab, Ctrl-C and arrows on a small screen
  ✓  178 [firefox] › test/app-views.spec.js:1293:5 › desktop › terminal back link returns to the thread when opened from a thread, else Agents (890ms)
  ✓  179 [firefox] › test/app-views.spec.js:1310:1 › old Features URLs redirect to Projects preserving the query (498ms)
  ✓  180 [firefox] › test/app-views.spec.js:1327:1 › Projects uses a stacked sidebar at 700px and a compact selector on phones (3.5s)
  ✓  181 [firefox] › test/app-views.spec.js:1338:1 › catalog uses the hub key and distinguishes same-name paths on desktop and phone (588ms)
  ✓  182 [firefox] › test/app-views.spec.js:1354:1 › a discovery-only selection and its tool draft survive disconnect and reconnect (11.7s)
  ✓  183 [firefox] › test/app-views.spec.js:1374:1 › discovery refresh rejects superseded results and retries failures (910ms)
  ✓  184 [firefox] › test/app-views.spec.js:1410:1 › settings snapshots reconcile saved projects in revision order (798ms)
  ✓  185 [firefox] › test/app-views.spec.js:1439:1 › a sidebar selection made during a sessions failure normalizes when the hub returns (553ms)
  ✓  186 [firefox] › test/app-views.spec.js:1463:1 › Projects sidebar merges entries that differ only by a trailing slash (342ms)
  ✓  187 [firefox] › test/app-views.spec.js:1477:1 › Threads page picks the first project lead when duplicate path spellings exist (332ms)
  ✓  188 [firefox] › test/app-views.spec.js:1544:3 › feature pipeline › sparse desktop rail preserves 9 canonical stages, compact empty stops, links, cues and scope metadata (497ms)
  ✓  189 [firefox] › test/app-views.spec.js:1611:3 › feature pipeline › empty scope shows empty message once without rail, and delayed selected-project index hides empty until ready (584ms)
  ✓  190 [firefox] › test/app-views.spec.js:1658:3 › feature pipeline › preview limits, boundary, and keyboard expand/collapse keep other stages independent (3.5s)
  ✓  191 [firefox] › test/app-views.spec.js:1720:3 › feature pipeline › scope switching isolates expansions for All projects and selected projects and restores on return (994ms)
  ✓  192 [firefox] › test/app-views.spec.js:1756:3 › feature pipeline › open-stage live refresh preserves or falls back focus, retains expansion across cap, and does not steal outside focus (619ms)
  ✓  193 [firefox] › test/app-views.spec.js:1816:3 › feature pipeline › narrow desktop rail never wraps, scrolls to trailing empty stops via keyboard, operates heading-edge overflow controls, and focuses heading when last thread polls out (2.9s)
  ✓  194 [firefox] › test/app-views.spec.js:1984:3 › Agents sidebar collapse › fresh desktop open, independent toggles, divider/outer hover, keyboard, selection preservation, and reload independence (2.0s)
  ✓  195 [firefox] › test/app-views.spec.js:2105:3 › Agents sidebar collapse › narrow breakpoint 900/899 preserves saved state and updates tree zoom/controls immediately before next poll (1.5s)
  ✓  196 [firefox] › test/app-views.spec.js:2171:3 › Agents sidebar collapse › toggle focus and visibility survive a refreshed existing tree (5.5s)
  ✓  197 [firefox] › test/app-views.spec.js:2191:3 › Agents sidebar collapse › archived-only no-tree shows lead list with tabs hidden, then reapplies saved state on archived package selection (499ms)
  ✓  198 [firefox] › test/app-views.spec.js:2226:3 › Agents sidebar collapse › terminal alignment, tall dock bounds across viewport resize and reload, and fullscreen tab hiding (4.4s)
  ✓  199 [firefox] › test/app-views.spec.js:2338:3 › Agents sidebar collapse › package selection with closed details replaces agent selection, updates on poll, and keeps tree reachable on narrow default lead (20.7s)
  ✓  200 [firefox] › test/app-views.spec.js:2396:3 › Agents sidebar collapse › wide touch-only reveal, hit-testing, touch activation, and reduced motion (3.6s)

  28 skipped
  172 passed (4.9m)
```

### `Overflow mutation: npm --prefix viewer run test:browser -- test/app-views.spec.js --project=chromium --grep "desktop .*succession chain"`

```text
exit 1

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js --project=chromium --grep desktop .*succession chain


Running 1 test using 1 worker

(node:3611488) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✘  1 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (423ms)


  1) [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation

    Error: expect(received).toBeLessThanOrEqual(expected)

    Expected: <= 1
    Received:    907

      293 |         await expect(page.locator('.agents-zoom')).toHaveText('100%');
      294 |         expect(await page.locator('.agents-tree').evaluate(el => el.scrollLeft)).toBe(0);
    > 295 |         expect(await page.locator('.agents-tree').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
          |                                                                                                    ^
      296 |         const tree = await page.locator('.agents-tree').boundingBox();
      297 |         for (const card of await page.locator('.agents-children .agents-box').all()) {
      298 |           const box = await card.boundingBox();
        at /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w20/viewer/test/app-views.spec.js:295:100

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

    Error Context: test-results/app-views-desktop-successi-aa11f-itions-and-phone-navigation-chromium/error-context.md

  1 failed
    [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation
```

### `SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js --grep "succession chain" (restored)`

```text
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js --grep succession chain


Running 4 tests using 2 workers

(node:3612712) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:3612715) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  2 [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (614ms)
  ✓  3 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (633ms)
  ✓  1 [firefox] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (1.6s)
  ✓  4 [firefox] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (939ms)

  4 passed (5.9s)
```

## Validation

### `node --test viewer/test/app-agents.test.js`

```text
exit 0
ok 9 - tree handles old leads, orphans, ordering, exclusions and cycles
  ---
  duration_ms: 0.898259
  type: 'test'
  ...
# Subtest: agents reads stage from worktree or saved status without one
ok 10 - agents reads stage from worktree or saved status without one
  ---
  duration_ms: 32.33069
  type: 'test'
  ...
# Subtest: review rounds use latest fixing or clean card including replaced cards
ok 11 - review rounds use latest fixing or clean card including replaced cards
  ---
  duration_ms: 0.828996
  type: 'test'
  ...
# Subtest: review reports and finished timestamps use the newest result
ok 12 - review reports and finished timestamps use the newest result
  ---
  duration_ms: 1.016314
  type: 'test'
  ...
# Subtest: agents carry the account name and the latest move, with removed accounts named as such
ok 13 - agents carry the account name and the latest move, with removed accounts named as such
  ---
  duration_ms: 0.895423
  type: 'test'
  ...
# Subtest: archived packages with leads remain in the agents payload
ok 14 - archived packages with leads remain in the agents payload
  ---
  duration_ms: 2.549338
  type: 'test'
  ...
# Subtest: merged cards do not make the lead need the user
ok 15 - merged cards do not make the lead need the user
  ---
  duration_ms: 0.479958
  type: 'test'
  ...
# Subtest: agents expose verified and merged stages and null for unopened package items
ok 16 - agents expose verified and merged stages and null for unopened package items
  ---
  duration_ms: 1.606794
  type: 'test'
  ...
# Subtest: compacted sessions preserve has_brief, fallback display_title and hide private brief fields
ok 17 - compacted sessions preserve has_brief, fallback display_title and hide private brief fields
  ---
  duration_ms: 1.780557
  type: 'test'
  ...
# Subtest: agents expose restart_eligible and redacted restart outcome for live root leads
ok 18 - agents expose restart_eligible and redacted restart outcome for live root leads
  ---
  duration_ms: 1.046292
  type: 'test'
  ...
# Subtest: agents expose bounded public restart_history alongside latest restart outcome
ok 19 - agents expose bounded public restart_history alongside latest restart outcome
  ---
  duration_ms: 0.528501
  type: 'test'
  ...
# Subtest: succession positions preserve handoffs, restart attribution and compact projection
ok 20 - succession positions preserve handoffs, restart attribution and compact projection
  ---
  duration_ms: 5.061274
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
# duration_ms 271.292307
```

### `SUCCESSION_SCREENSHOTS=1 npm --prefix viewer run test:browser -- test/app-views.spec.js --grep "succession chain"`

```text
exit 0

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-views.spec.js --grep succession chain


Running 4 tests using 2 workers

(node:3347354) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:3347384) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  1 [chromium] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (2.0s)
  ✓  3 [chromium] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (1.9s)
  ✓  2 [firefox] › test/app-views.spec.js:276:5 › phone › succession chain shows account positions and phone navigation (4.4s)
  ✓  4 [firefox] › test/app-views.spec.js:276:5 › desktop › succession chain shows account positions and phone navigation (2.5s)

  4 passed (21.7s)
```

### `npm --prefix viewer run test:browser -- test/app-views.spec.js`

The full run began before the two vertical bounds assertions were added; the focused run above covers those final assertions.

```text
exit 0
  ✓  127 [chromium] › test/app-views.spec.js:1160:5 › desktop › sessions URL redirects to Agents (445ms)
  ✓  128 [chromium] › test/app-views.spec.js:1165:5 › desktop › the New thread screen offers found repositories and earlier projects (377ms)
  ✓  125 [firefox] › test/app-views.spec.js:452:5 › desktop › agent tree keeps selection and shows agent details (18.8s)
  ✓  129 [chromium] › test/app-views.spec.js:1187:5 › desktop › view only blocks input and typing discards mouse and queued paste (3.7s)
  ✓  131 [chromium] › test/app-views.spec.js:1224:7 › desktop › terminal aborts a queued paste after http failure (849ms)
  ✓  130 [firefox] › test/app-views.spec.js:520:5 › desktop › activity, memory and question paths render from the agents API (1.9s)
  ✓  132 [chromium] › test/app-views.spec.js:1224:7 › desktop › terminal aborts a queued paste after network failure (877ms)
  ✓  133 [firefox] › test/app-views.spec.js:571:7 › desktop › real agents payload renders direct question trail (889ms)
  ✓  134 [chromium] › test/app-views.spec.js:1241:5 › desktop › the terminal shows the pane and sends typed keys without an extra Enter (1.4s)
  ✓  136 [chromium] › test/app-views.spec.js:1259:5 › desktop › a typed semicolon is sent as backslash-semicolon, one argument (714ms)
  -  137 [chromium] › test/app-views.spec.js:1271:5 › desktop › the key row sends Esc, Tab, Ctrl-C and arrows on a small screen
  ✓  138 [chromium] › test/app-views.spec.js:1285:5 › desktop › terminal back link returns to the thread when opened from a thread, else Agents (636ms)
  ✓  139 [chromium] › test/app-views.spec.js:1302:1 › old Features URLs redirect to Projects preserving the query (408ms)
  ✓  140 [chromium] › test/app-views.spec.js:1319:1 › Projects uses a stacked sidebar at 700px and a compact selector on phones (270ms)
  ✓  141 [chromium] › test/app-views.spec.js:1330:1 › catalog uses the hub key and distinguishes same-name paths on desktop and phone (271ms)
  ✓  135 [firefox] › test/app-views.spec.js:571:7 › desktop › real agents payload renders relayed question trail (4.3s)
  ✓  143 [firefox] › test/app-views.spec.js:596:5 › desktop › activity handles timing, memory and waiting variations (3.3s)
  ✓  144 [firefox] › test/app-views.spec.js:627:5 › desktop › live restart button appears only for eligible root leads including getting-ready leads (4.9s)
  ✓  145 [firefox] › test/app-views.spec.js:670:5 › desktop › live restart confirms before posting, cancels cleanly, and prevents repeat submission (1.6s)
  ✓  142 [chromium] › test/app-views.spec.js:1346:1 › a discovery-only selection and its tool draft survive disconnect and reconnect (11.5s)
  ✓  147 [chromium] › test/app-views.spec.js:1366:1 › discovery refresh rejects superseded results and retries failures (819ms)
  ✓  148 [chromium] › test/app-views.spec.js:1402:1 › settings snapshots reconcile saved projects in revision order (744ms)
  ✓  149 [chromium] › test/app-views.spec.js:1431:1 › a sidebar selection made during a sessions failure normalizes when the hub returns (556ms)
  ✓  150 [chromium] › test/app-views.spec.js:1455:1 › Projects sidebar merges entries that differ only by a trailing slash (402ms)
  ✓  151 [chromium] › test/app-views.spec.js:1469:1 › Threads page picks the first project lead when duplicate path spellings exist (445ms)
  ✓  152 [chromium] › test/app-views.spec.js:1536:3 › feature pipeline › sparse desktop rail preserves 9 canonical stages, compact empty stops, links, cues and scope metadata (618ms)
  ✓  153 [chromium] › test/app-views.spec.js:1603:3 › feature pipeline › empty scope shows empty message once without rail, and delayed selected-project index hides empty until ready (817ms)
  ✓  154 [chromium] › test/app-views.spec.js:1650:3 › feature pipeline › preview limits, boundary, and keyboard expand/collapse keep other stages independent (777ms)
  ✓  155 [chromium] › test/app-views.spec.js:1712:3 › feature pipeline › scope switching isolates expansions for All projects and selected projects and restores on return (1.2s)
  ✓  156 [chromium] › test/app-views.spec.js:1748:3 › feature pipeline › open-stage live refresh preserves or falls back focus, retains expansion across cap, and does not steal outside focus (936ms)
  ✓  146 [firefox] › test/app-views.spec.js:720:5 › desktop › live restart selects waiting replacement after pending poll and retries lost POST by same attempt (10.1s)
  ✓  157 [chromium] › test/app-views.spec.js:1808:3 › feature pipeline › narrow desktop rail never wraps, scrolls to trailing empty stops via keyboard, operates heading-edge overflow controls, and focuses heading when last thread polls out (3.3s)
  ✓  158 [firefox] › test/app-views.spec.js:798:5 › desktop › live restart respects user selection changes while pending (1.2s)
  ✓  159 [chromium] › test/app-views.spec.js:1976:3 › Agents sidebar collapse › fresh desktop open, independent toggles, divider/outer hover, keyboard, selection preservation, and reload independence (2.1s)
  ✓  161 [chromium] › test/app-views.spec.js:2097:3 › Agents sidebar collapse › narrow breakpoint 900/899 preserves saved state and updates tree zoom/controls immediately before next poll (1.6s)
  ✓  160 [firefox] › test/app-views.spec.js:832:5 › desktop › live restart keeps failure and recovery link visible across refresh and refreshes on stale 409 (7.2s)
  ✓  162 [chromium] › test/app-views.spec.js:2163:3 › Agents sidebar collapse › toggle focus and visibility survive a refreshed existing tree (5.3s)
  ✓  163 [firefox] › test/app-views.spec.js:884:5 › desktop › live restart preserves failure and recovery link across reload and ignores another tab failure (2.1s)
  ✓  164 [chromium] › test/app-views.spec.js:2183:3 › Agents sidebar collapse › archived-only no-tree shows lead list with tabs hidden, then reapplies saved state on archived package selection (471ms)
  ✓  166 [chromium] › test/app-views.spec.js:2218:3 › Agents sidebar collapse › terminal alignment, tall dock bounds across viewport resize and reload, and fullscreen tab hiding (4.0s)
  ✓  165 [firefox] › test/app-views.spec.js:930:5 › desktop › live restart reconciles pending outcome after reload, ignores unrelated attempt, and retries lost POST with same identity (9.0s)
  ✓  168 [firefox] › test/app-views.spec.js:1015:5 › desktop › live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome (12.1s)
  ✓  167 [chromium] › test/app-views.spec.js:2330:3 › Agents sidebar collapse › package selection with closed details replaces agent selection, updates on poll, and keeps tree reachable on narrow default lead (20.4s)
  ✓  170 [chromium] › test/app-views.spec.js:2388:3 › Agents sidebar collapse › wide touch-only reveal, hit-testing, touch activation, and reduced motion (566ms)
  ✓  169 [firefox] › test/app-views.spec.js:1160:5 › desktop › sessions URL redirects to Agents (4.0s)
  ✓  171 [firefox] › test/app-views.spec.js:1165:5 › desktop › the New thread screen offers found repositories and earlier projects (697ms)
  ✓  172 [firefox] › test/app-views.spec.js:1187:5 › desktop › view only blocks input and typing discards mouse and queued paste (4.1s)
  ✓  173 [firefox] › test/app-views.spec.js:1224:7 › desktop › terminal aborts a queued paste after http failure (957ms)
  ✓  174 [firefox] › test/app-views.spec.js:1224:7 › desktop › terminal aborts a queued paste after network failure (936ms)
  ✓  175 [firefox] › test/app-views.spec.js:1241:5 › desktop › the terminal shows the pane and sends typed keys without an extra Enter (1.5s)
  ✓  176 [firefox] › test/app-views.spec.js:1259:5 › desktop › a typed semicolon is sent as backslash-semicolon, one argument (683ms)
  -  177 [firefox] › test/app-views.spec.js:1271:5 › desktop › the key row sends Esc, Tab, Ctrl-C and arrows on a small screen
  ✓  178 [firefox] › test/app-views.spec.js:1285:5 › desktop › terminal back link returns to the thread when opened from a thread, else Agents (1.2s)
  ✓  179 [firefox] › test/app-views.spec.js:1302:1 › old Features URLs redirect to Projects preserving the query (652ms)
  ✓  180 [firefox] › test/app-views.spec.js:1319:1 › Projects uses a stacked sidebar at 700px and a compact selector on phones (4.5s)
  ✓  181 [firefox] › test/app-views.spec.js:1330:1 › catalog uses the hub key and distinguishes same-name paths on desktop and phone (688ms)
  ✓  182 [firefox] › test/app-views.spec.js:1346:1 › a discovery-only selection and its tool draft survive disconnect and reconnect (11.7s)
  ✓  183 [firefox] › test/app-views.spec.js:1366:1 › discovery refresh rejects superseded results and retries failures (1.2s)
  ✓  184 [firefox] › test/app-views.spec.js:1402:1 › settings snapshots reconcile saved projects in revision order (949ms)
  ✓  185 [firefox] › test/app-views.spec.js:1431:1 › a sidebar selection made during a sessions failure normalizes when the hub returns (696ms)
  ✓  186 [firefox] › test/app-views.spec.js:1455:1 › Projects sidebar merges entries that differ only by a trailing slash (697ms)
  ✓  187 [firefox] › test/app-views.spec.js:1469:1 › Threads page picks the first project lead when duplicate path spellings exist (700ms)
  ✓  188 [firefox] › test/app-views.spec.js:1536:3 › feature pipeline › sparse desktop rail preserves 9 canonical stages, compact empty stops, links, cues and scope metadata (937ms)
  ✓  189 [firefox] › test/app-views.spec.js:1603:3 › feature pipeline › empty scope shows empty message once without rail, and delayed selected-project index hides empty until ready (841ms)
  ✓  190 [firefox] › test/app-views.spec.js:1650:3 › feature pipeline › preview limits, boundary, and keyboard expand/collapse keep other stages independent (5.2s)
  ✓  191 [firefox] › test/app-views.spec.js:1712:3 › feature pipeline › scope switching isolates expansions for All projects and selected projects and restores on return (1.7s)
  ✓  192 [firefox] › test/app-views.spec.js:1748:3 › feature pipeline › open-stage live refresh preserves or falls back focus, retains expansion across cap, and does not steal outside focus (1.2s)
  ✓  193 [firefox] › test/app-views.spec.js:1808:3 › feature pipeline › narrow desktop rail never wraps, scrolls to trailing empty stops via keyboard, operates heading-edge overflow controls, and focuses heading when last thread polls out (3.4s)
  ✓  194 [firefox] › test/app-views.spec.js:1976:3 › Agents sidebar collapse › fresh desktop open, independent toggles, divider/outer hover, keyboard, selection preservation, and reload independence (2.4s)
  ✓  195 [firefox] › test/app-views.spec.js:2097:3 › Agents sidebar collapse › narrow breakpoint 900/899 preserves saved state and updates tree zoom/controls immediately before next poll (2.5s)
  ✓  196 [firefox] › test/app-views.spec.js:2163:3 › Agents sidebar collapse › toggle focus and visibility survive a refreshed existing tree (5.7s)
  ✓  197 [firefox] › test/app-views.spec.js:2183:3 › Agents sidebar collapse › archived-only no-tree shows lead list with tabs hidden, then reapplies saved state on archived package selection (968ms)
  ✓  198 [firefox] › test/app-views.spec.js:2218:3 › Agents sidebar collapse › terminal alignment, tall dock bounds across viewport resize and reload, and fullscreen tab hiding (6.9s)
  ✓  199 [firefox] › test/app-views.spec.js:2330:3 › Agents sidebar collapse › package selection with closed details replaces agent selection, updates on poll, and keeps tree reachable on narrow default lead (21.4s)
  ✓  200 [firefox] › test/app-views.spec.js:2388:3 › Agents sidebar collapse › wide touch-only reveal, hit-testing, touch activation, and reduced motion (8.0s)

  Slow test file: [firefox] › test/app-views.spec.js (5.7m)
  Consider running tests from slow files in parallel. See: https://playwright.dev/docs/test-parallel
  28 skipped
  172 passed (5.8m)
```

## Earlier attempt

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

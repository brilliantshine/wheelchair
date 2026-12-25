# Remediation 8 — full-run-time-limits

Verification attempt 8 checked `b91fe672e`: both verifiers PASS (claude). Full run on `b842e76ab`, the same code plus plan Log lines:

```text
commit b842e76abfbcfc6b795536e3c7eac2093890312d
suite viewer-browser exit 1 seconds 2194
suite viewer-node exit 1 seconds 489
suite machine exit 1 seconds 635
suite test-support exit 0 seconds 211
suite sensitivity exit 0 seconds 8
suite codex exit 0 seconds 23
suite install exit 0 seconds 116
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 36
```

Every suite is within 75% of its limit. viewer-browser is at 61% (2194 of 3600 s); the highest other share is 55% (viewer-node 489 of 900 s).

viewer-node and machine failures are the same lists as full run 2, all confirmed on the base. In the browser suite, `app-settings.spec.js:781` and `background-settings-surfaces.spec.js:124` (both browsers) are confirmed on the base (Remediation 4). Two failures are new. I could not reproduce either on the base 63d567e95: 26 runs each under CPU load, all passed. They are therefore must-fix:

1. Chromium `app-project-board.spec.js:367` 'phone hold places in both modes...' at :378, `data-col-id` expected "active", received "someday". The `hold` helper releases after a fixed real 460 ms; the page's hold fires on a 400 ms page timer.
2. Firefox `app-picture-zoom.spec.js:1067` 'with only 304 chat polls...' at :1081, `world.chat.length` expected > 3, received 3. On the branch under load it failed 1 of 6 with the same error. A Node-side count is read before the route handler records the poll.

Retry commands for the next attempt: `npm --prefix viewer run test:browser -- app-project-board.spec.js app-picture-zoom.spec.js`. Failed commit: `b842e76ab`.

## T22

Spec S4, Decision 5: wait on the real event; never a looser assertion; no retries, no longer fixed sleeps, no raised timeouts.

Failure (the full run on b842e76ab, Chromium): `viewer/test/app-project-board.spec.js:367`, 'quick manage gestures › phone hold places in both modes, supports chevrons and tears down at breakpoint', at line 378: `Expected: "active"`, `Received: "someday"` for `data-col-id`. A hold did not register. It passed 20/20 on the base 63d567e95 under heavy load and 6/6 on the branch under load, so it is a rare load-timing failure, but it is not confirmed on the base and must be fixed.

Cause to address: the test helper `hold(page, target)` (`app-project-board.spec.js:203-206`) presses the mouse, waits a fixed real 460 ms, then releases. The page's phone hold fires on a 400 ms page timer (`viewer/pages/project-board.js:121-127`, `setTimeout(..., 400)` in `beginGesture`). Under load the pointerdown handling plus a late timer can exceed 460 ms of real time, so the release arrives first and `teardown` cancels the hold. The fixed 460 ms is a fixed sleep standing in for an event.

Objective: make `hold` release only after the page's hold has actually fired. Suggested approach (pick a different one only if it is equally exact, and say why): before `page.mouse.down()`, install a one-shot observer in the page on the target element (for example `target.evaluate(...)` returning nothing, which stores a promise on `window`). The observer resolves when the element's `holding` class has been added and then removed. `beginGesture` adds `holding` at pointerdown; the timer's `teardown(false)` removes it when the hold fires (`project-board.js:75-77`). Then `page.mouse.down()`, await that promise in the page (`page.evaluate(() => window.__holdFired)` or similar), then `page.mouse.up()`. Make sure a re-render that replaces the node after firing still resolves it. If the node is replaced, the class removal on the old node has already happened, because teardown runs before render. Delete the `waitForTimeout(460)`. Keep every caller and assertion unchanged. `hold` is used for cards and lane heads; both go through `beginGesture`, which marks the node with `holding`.

Also check: any caller where the hold is expected NOT to fire (for example an Escape in the middle of a gesture) must not be routed through the new wait. Read every `hold(` caller (lines about 331-380) and report.

Validation, paste the output tails:
- `npm --prefix viewer run test:browser -- test/app-project-board.spec.js --project=chromium --project=firefox` once.
- The quick manage gesture tests (`-g "quick manage gestures"`) in Chromium with `--repeat-each=5` under CPU load (`for i in $(seq $(nproc)); do (timeout 900 sh -c 'while :; do :; done') & done`, killing only your own PIDs afterwards).
- Proof that the wait is real: temporarily change the page timer at `viewer/pages/project-board.js` from 400 to 900. With the old helper the phone hold test would fail; with yours it must still pass. Revert the page change; `git diff viewer/pages` must be empty.

Ownership: `viewer/test/app-project-board.spec.js` only. Report `docs/plans/full-run-time-limits/reports/T22.md`.

## T23

Spec S4, Decision 5: wait on the real event; never a looser assertion; no retries, no longer fixed sleeps, no raised timeouts.

Failure (the full run on b842e76ab, Firefox): `viewer/test/app-picture-zoom.spec.js:1067`, 'mockups popup: a bound comparison original that goes 404 › with only 304 chat polls, the popup finds the 404 itself...', at line 1081: `expect(world.chat.length).toBeGreaterThan(from)`, `Expected: > 3`, `Received: 3`. On the branch under CPU load it failed 1 of 6 with the same error. On the base 63d567e95 it passed 26 of 26, so it is not confirmed on the base and must be fixed. Neither this spec nor the page code changed on the branch.

Cause to address: `world.chat` is filled by the Node-side route handler (`app-picture-zoom.spec.js:1023-1027`) only after `route.fetch` resolves. During `nextExact`'s `page.clock.runFor(16000)` the page sends its chat poll. `nextExact` returns once the popup's exact-source fetch is seen (`:1057-1065`). The test then reads `world.chat.length` at once. In Firefox under load the chat poll's handler may not have recorded it yet. This is the same pattern verification attempt 7 found elsewhere: a Node-side count read before the handler ran.

Objective: before the checks at line 1081, wait on the real event: the chat poll from that interval has been answered. For example, arm `page.waitForResponse` for a chat-poll response (`isChatPoll(new URL(r.url()), world.made.id)`) before `nextExact(page, world)`, and await it after. Or count in-flight chat handlers, the way `world.inflight` already does for exact fetches (`:1037-1041`), and wait for a recorded poll. Choose the one that waits for exactly the poll this assertion is about, and say why. Keep `expect(world.chat.length).toBeGreaterThan(from)` and `every(c => c === 304)` and every other assertion unchanged. Do not add a timeout argument or a sleep. If the same race exists for the 503 and 200 steps (`:1091-1093`), say so, but change them only if they assert on `world.chat`.

Validation, paste the output tails:
- `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js --project=chromium --project=firefox` once.
- This test in Firefox with `--repeat-each=10` under CPU load (`for i in $(seq $(nproc)); do (timeout 900 sh -c 'while :; do :; done') & done`, killing only your own PIDs afterwards).

Ownership: `viewer/test/app-picture-zoom.spec.js` only. Report `docs/plans/full-run-time-limits/reports/T23.md`.


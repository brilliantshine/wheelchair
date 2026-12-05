---
slug: weekly-usage-forecast
date: 2026-12-05
implemented-by: "Standard Gemini 4 Hydrogen, Standard Claude Sonnet 5.5, Standard GPT-6.1 Terra, Light GPT-6 Luna"
verified-by:
  - round: 4
    lane: GPT / gpt-6.2-sol
    checks: weekly observation, conservative forecast, placement, and Settings
---

# Completion Report — Weekly usage forecast

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1. Periodic weekly probes for live and idle accounts | This run | `viewer/app/usage-poll.js:14`, `viewer/app/usage-poll.js:43`, `viewer/app/usage-poll.js:52` | Cadence, active accounts, removal and pause, fallback and slow-machine race in `viewer/test/char-hub-dispatch.test.js`. |
| S1. Separate timed history, weekly readings, current snapshots and holds | This run | `viewer/app/hub.js:251`, `viewer/app/usage.js:236`, `viewer/app/usage.js:267`, `viewer/app/usage.js:308`, `viewer/app/sessions.js:822` | Usage store, legacy migration, receipt ordering, limit-only update, retention, probe race and expiry fixtures. |
| S2. Freshest weekly use for display, reserve and placement | This run | `viewer/app/usage.js:64`, `viewer/app/usage.js:83`, `viewer/app/usage.js:396`, `viewer/app/usage.js:418`, `viewer/app/balancer.js:140`, `viewer/app/balancer.js:145`, `viewer/pages/settings.js:2397` | Reset-less and expired selections, display forwarding, ranking, leave threshold and wait expiry. |
| S2. Evidence of sustained use and the conservative three-hour cap | This run | `viewer/app/usage.js:114`, `viewer/app/usage.js:147`, `viewer/app/usage.js:170`, `viewer/app/usage.js:206` | Burst, return, interval boundary, exact threshold, sustained cadence, delayed reads, cross-account use, and rollover fixtures. |
| S3. Use the estimate in Usage and both placement paths | This run | `viewer/app/usage.js:220`, `viewer/app/usage.js:444`, `viewer/app/balancer.js:52`, `viewer/app/balancer.js:59`, `viewer/app/balancer.js:74`, `viewer/pages/settings.js:2683` | Current and forecast reserve, account selection and immediate switch, forecast-only dot and existing low usage alert. |
| S3. Continue at the session's original limit expiry | This run | `viewer/app/sessions.js:823`, `viewer/app/sessions.js:1205` | `viewer/test/app-switch.test.js` holds the immediate switch and observes Continue at session expiry while a longer account hold remains active. |
| S3. Explain the forecast and the reserve in Settings and the guide | This run | `viewer/pages/settings.js:2644`, `docs/guide/agents-and-models.md:17`, `docs/guide/settings.md:29` | Both browser specs, guide index and source references checked against the integrated code. |
| S4. Controlled validation and file-specific picker | This run | `viewer/test/app-usage.test.js`, `viewer/test/app-balancer.test.js`, `viewer/test/app-switch.test.js`, `viewer/test/app-hub.test.js`, `viewer/test/char-hub-dispatch.test.js`, `viewer/test/app-accounts.spec.js`, `viewer/test/app-settings.spec.js` | Commands and summaries below. |

## Deviations from plan

None.

## Routers

`viewer/AGENTS.md` now describes periodic live weekly observation and idle current reading publication.

## Validation evidence

`node --test viewer/test/app-usage.test.js viewer/test/app-balancer.test.js viewer/test/app-switch.test.js viewer/test/app-hub.test.js viewer/test/app-openrouter-usage.test.js viewer/test/char-hub-dispatch.test.js machine/test/name-guard.test.js`

```text
# tests 275
# pass 275
# fail 0
```

The final placement edge also passed the independently repeated `node --test viewer/test/app-balancer.test.js` gate.

```text
# tests 53
# pass 53
# fail 0
```

`npm --prefix viewer run test:browser -- test/app-accounts.spec.js test/app-settings.spec.js`

```text
2 skipped
386 passed
```

The separate rerun of the final warning text and real persisted-probe fixtures reported `10 passed`.

The file-specific picker command `node --test machine/test/name-guard.test.js machine/test/session-compaction.test.js` reported `14 passed`. The picker also selects the whole viewer Node and browser suites because of the Settings page. Those suites are part of the full run after verification. An earlier file-specific pass covering the hub changes selected 59 Node files and `browser.spec.js`. The browser spec reported `122 passed`. The Node selection reported `1129 passed, 1 failed`.

The only failed test was `viewer/test/app-snapshot.test.js` — “list matches the captured response without rereading unchanged files”. The same test at comparison commit `a27a79c547f2768373a19427550df3dfb6420288` reproduced the same assertion diagnostic. The captured response lacks the already-existing fields `board_lane` and `show_in_threads`.

Independent arithmetic checks matched exhaustive interval-pair calculations across 250 generated multi-account histories. The independent fixture run passed delayed sustained use, a flat update, time aging, and a five-hour burst with a small return.

## Known gaps / residual risks

Time bounds come from actual provider probes. Forecast availability depends on receiving enough weekly observations from signed-in, reachable accounts. Automatic retry of a forecast-held switch belongs to the dependent follow-up.

## Remediation rounds

### Attempt 1

The verifier at `65da964892a8056fa8e6588dfcbc8f2203b28fc1` found that a newer probe with a different already-expired reset could preserve the previous series. `viewer/app/usage.js:309` now retires those timed samples while retaining the latest reported weekly observation. The regression in `viewer/test/app-usage.test.js:661` exercises the stale reserve with another account supplying a future refill. The prior implementation failed it with positive pace. The fixed implementation independently passed all 45 targeted checks, and the separate reproduction returned zero pace and no forecast hold.

The initial Claude verifier request resolved to GPT / gpt-6.2-sol. Its 275 Node cases, 386 browser checks and 14 file-specific machine checks passed before reporting the reset gap.

### Attempt 2

The verifier at `d10f7d21d107dffeb9ab7b527846398fa0e15cf6` passed all 276 Node and 386 browser checks and confirmed the changed-probe-reset regression. It found a distinct case where the passage of time across a conflicting live reset could start a forecast hold while headroom and the earliest refill stayed fixed.

`viewer/app/usage.js:129` now evaluates whether the conflicting window was unexpired at its recorded hub receipt. A superseded series stays suppressed as that report expires, while timed observations newer than the live report can support a fresh series. The independent controlled reproduction retains 38% headroom and the same future refill with zero pace and no reserve hold at both evaluation times. The required task gate passed all 47 tests. The earlier expired-probe reset fixture and 250-history arithmetic check passed again.

### Attempt 3

At `07c67d5dcbdf01c0aeaf6533ee5df4908a374209`, the verifier confirmed both previous fixes and passed the 278 Spec Node cases, 386 browser checks, and the file-specific picker checks. It reproduced a backward move of the three-hour anchor when the latest counted increase aged past the 24-hour lower bound or its timed series expired. Both replays kept weekly headroom at 38% and the earliest refill fixed. The moving anchor started a warning and reserve hold for both new starts and immediate switches.

The lead approved a timing-only ceiling. [REMEDIATION-3.md](REMEDIATION-3.md) records the decision. `viewer/app/usage.js:170` compares the cap at the latest eligible increase with the caps at newer measured bounds that just lost eligibility. Only still-eligible intervals contribute to the calculation. The regression at `viewer/test/app-usage.test.js:723` covers both clock-only failures, an exact positive lower cap and a later eligible increase restoring the estimate.

I independently reran all 48 task checks. Both verifier replays kept the warning and reserve clear and the same account available to starts and immediate switches. A separate deterministic check covered 16,000 fixed-horizon clock steps across 500 histories, including 186 positive forecasts, with no increase in rate or risk. The 250-history arithmetic check matched the original calculation on unaffected histories.

### Attempt 4

The independent verifier returned PASS for `3b136e40b626b5a944ff0d079bddfd85d7914000`. It reproduced the two earlier failures on the previous checked commit and confirmed that both placement paths remain eligible across both clock-only replays. A positive fixture measured a 1.00 percentage-point-per-hour timing-only ceiling, down from 3.625 at the older anchor alone. A later eligible increase restored a 2.67 point-per-hour estimate. The expired-probe-reset and live-window-expiry regressions passed again.

```text
Spec Node: 279 passed, 0 failed
Spec browser (Chromium and Firefox): 386 passed, 2 skipped
Viewer picker: 341 passed, 0 failed
Machine picker: 2 passed, 0 failed
```

### Full repository run


```text
commit 3b136e40b626b5a944ff0d079bddfd85d7914000
suite viewer-browser exit 1 seconds 892
suite viewer-node exit 1 seconds 288
suite machine exit 0 seconds 219
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 22
suite install exit 0 seconds 58
suite sudo-helper exit 0 seconds 9
```

Six suites exited successfully. Viewer Node passed 1,576 tests and had one baseline failure. Viewer browser passed 2,585 tests, skipped 47, and had seven baseline failures. All eight failures were reproduced in the same tests at comparison commit `a27a79c547f2768373a19427550df3dfb6420288`.

- `viewer/test/app-snapshot.test.js`, “list matches the captured response without rereading unchanged files”: the assertion diagnostic is byte-for-byte identical on main and the checked commit. Both responses contain the existing `board_lane` and `show_in_threads` fields compared with the older snapshot fixture.
- Chromium `viewer/test/app-asides.spec.js`, “archiving makes all aside controls read-only and hides creation controls”: the main rerun reproduced the 30-second Playwright test timeout and the same `page.unrouteAll: Target page, context or browser has been closed` teardown error. The two error-detail sections matched exactly.
- Chromium `viewer/test/app-hidden-tabs.spec.js`, “an aside poll pauses while hidden, and a closed aside is not polled on show”: main timed out on the same `getByRole('button', { name: /Aside 1 ·/ })` click, with the Threads navigation group toggle intercepting pointer events in both runs.
- Chromium `viewer/test/app-threads.spec.js`, phone “S4: a double tap sends one press, and a card answered elsewhere shows answered with no error”: both builds expected `You picked Not quite` and received `Answered` in the same five-second locator assertion.
- Chromium `viewer/test/background-rendering.spec.js`, Features stage panel at 1280px and 390px: each matching main rerun found nine `.v-group` elements where the fixture expects eight.
- Firefox `viewer/test/background-rendering.spec.js`, Features stage panel at both widths: both matching main reruns reproduced the same nine-versus-eight `.v-group` assertion.

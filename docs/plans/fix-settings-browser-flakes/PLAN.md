---
slug: fix-settings-browser-flakes
status: verifying
created: 2026-11-29
---

# Fix flaky Settings browser tests under parallel load

**Idea:** `IDEA.md` — stabilize the six parallel-load browser test flakes in `viewer/test/app-settings.spec.js` (slow upload in Chromium, five-tab phone layout in Firefox, and four live-refresh rollback tests in Firefox) without weakening assertions or removing Firefox coverage.

## Open Questions

*(None — every fix has a direct, root-cause default recorded in the Decision Log.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Fix the slow-upload test (`viewer/test/app-settings.spec.js:561-583`) by removing the racy intermediate `expect.poll` and 300 ms sleep and waiting for `.lead-names-custom .note` to show `'1 name: Ada'` (15 s timeout). *(Simplified by D7.)* | `expect.poll` on `lead_name_list === 'custom'` can pass on the first upload PUT before the queued `nato` PUT and corrective `custom` PUT run (`viewer/pages/settings.js:834-863`). `.lead-names-custom .note` is only updated to `'1 name: Ada'` by `showLeadNames()` after the final corrective save completes and `settleLeadChoice(true)` clears `leadSaves.choice`. | defaulted |
| D2 | Fix the five-tab phone layout test (`viewer/test/app-settings.spec.js:1730-1744`) with a 15 s timeout on the five-tab assertion and `test.slow()`. *(Updated by D8.)* | `openPage` waits only for document navigation, not for `settings.js`'s startup reads and `renderCategory()` (`viewer/pages/settings.js:3529-3535`). Under parallel Firefox load, server setup + two navigations + initial render can exhaust Playwright's 5 s expect timeout or 30 s test deadline. | defaulted |
| D3 | Wait for the rendered category `.catview[data-category="<hash>"]` (15 s timeout) inside `live refresh`'s `open(page, hash)` helper (`viewer/test/app-settings.spec.js:1763`), and in `:2024` install `holdNextRead(page)` before `prefs(page, { tool_steps: 'hide' })`. *(Updated by D9.)* | Without waiting for initial render, `holdNextRead(page)` can capture startup's `GET /wheelchair/api/settings` in `:2040` and `:2054`, preventing `#bal-leave` or `Claude standard model` from ever rendering. Waiting for `.catview[data-category="<hash>"]` confirms startup's `GET /wheelchair/api/settings` finished and `renderCategory()` ran without firing on `#error` (`viewer/pages/settings.js:3446,3540-3542`). Installing `holdNextRead` before `prefs()` in `:2024` prevents a 5 s poll tick from racing ahead of the gate. | defaulted |
| D4 | Add a test-only `x-wc-test-probe: 1` request header to `settings(page)` (`viewer/test/app-settings.spec.js:29`) and make `holdNextRead(page)` bypass requests carrying that header via `route.fallback()`. | Test assertions in `:2061` and `:2198` call `settings(page)` between `read.held()` and `read.release()`. Bypassing probes ensures they are never captured, never blocked by the follow-up gate, and never confused with page reads. | defaulted |
| D5 | In `holdNextRead(page)` (`viewer/test/app-settings.spec.js:1791-1808`), close a follow-up gate on capture (not at `release()`) for all subsequent non-probe `GET /wheelchair/api/settings` requests, stamp the fulfilled held response with a unique `x-wc-held-read` header, track page-side settlement via a test-only `window.fetch` wrapper that marks the token settled in a `setTimeout(..., 0)` macrotask after `res.json().finally(...)`, remove the fixed 400 ms sleep, and expose `unblock()` that releases the follow-up gate and awaits completion of both the primary and any held follow-up requests before unrouting. *(Updated by D10.)* | Closing the follow-up gate on capture stops both the 5 s poller (while held) and `readSettingsAfterWrite()`'s retry GET (after release) from landing and masking a rollback. A unique response header isolates the held read from any other fetch. Scheduling settlement in `setTimeout(..., 0)` after `res.json().finally(...)` guarantees `request()`'s `.catch()` and all nested async/await microtask continuations finish before `release()` returns. Awaiting primary and follow-up completions inside `unblock()` prevents `afterEach` from stopping the server while a request is still in flight. | defaulted |
| D6 | No production changes to `viewer/pages/settings.js` unless verification proves a production defect; no mockups (test-only change). | `MAP.md` and `docs/maps/settings-browser-timing.md` confirm explicit generation and revision guards are already in place (`viewer/pages/settings.js:122-135,162-165,187-212`). | defaulted |
| D7 | Simplify §1 by keeping the existing upload-holding route and waiting directly on `.lead-names-custom .note` (`'1 name: Ada'`), without tracking/asserting an exact count of 3 `PUT` requests. | `.lead-names-custom .note` only shows exact `'1 name: Ada'` after `showLeadNames()` runs at the end of the final corrective save (`viewer/pages/settings.js:807,821-828,834-863`). Asserting an exact PUT count couples the test to an internal save-queue detail. | review-round-1 |
| D8 | Call `test.slow()` at the start of all six affected tests (`:561`, `:1730`, `:2024`, `:2040`, `:2054`, `:2188`), and drop the redundant `#loading` wait in `:1730`. | Extends Playwright's shared 30 s test deadline to 90 s so isolated server startup, navigations, and 15 s waits have headroom under parallel load. In `:1730`, `#loading` is removed in the same synchronous step as rendering the five tabs (`viewer/pages/settings.js:3533-3535`). | review-round-1 |
| D9 | In `live refresh`'s `open(page, hash)`, wait for `.catview[data-category="${hash}"]` to be visible (15 s timeout) instead of `#loading` disappearing. | `#loading` is also removed on startup error (`viewer/pages/settings.js:3540-3542`); waiting for `.catview[data-category="${hash}"]` (`viewer/pages/settings.js:3446`) proves startup's `/settings` fetch finished and `renderCategory()` ran. | review-round-1 |
| D10 | Track in-flight follow-up `GET /wheelchair/api/settings` requests (and primary held request) in `holdNextRead(page)` so `await read.unblock()` waits for them to finish fulfilling before unrouting, and add a targeted 6-worker parallel-load validation command with distinct `--output` directories. | Ensures `readSettingsAfterWrite()`'s retry GET completes before `afterEach` stops `own.server`, and validates repeatability under concurrent browser load without concurrent runs clobbering each other's output directory. | review-round-1 |

## Spec

All edits are confined to `viewer/test/app-settings.spec.js`. Production files (including `viewer/pages/settings.js`) and `viewer/test/firefox-specs.js` are not modified.

```mermaid
flowchart TD
  A["Open Settings and wait for category view"] --> B["Install held-read gate"]
  B --> C{"Next GET /settings?"}
  C -- "test probe header" --> D["Bypass gate directly"]
  C -- "first page read" --> E["Fetch and hold stale response; close follow-up gate"]
  C -- "later page read" --> F["Hold behind follow-up gate"]
  E --> G["User saves newer value"]
  G --> H["Release stale response with unique header"]
  H --> I["Page parses JSON and drains microtasks"]
  I --> J["Check single-shot rollback assertions while follow-ups stay held"]
  J --> K["Unblock follow-ups, wait for them to finish, then unroute"]
```

### 1. Slow upload test in Chromium (`viewer/test/app-settings.spec.js:561-583`)

In `test('Custom picked again during a slow upload and another save stays Custom', ...)`:

- Call `test.slow()` at the start of the test so Playwright's test deadline is 90 s under parallel load.
- Keep the existing setup (`openPage`, `clearLeadNames`, selecting `'custom'`, the `**/settings/preferences` route that holds the upload PUT containing `lead_names` and continues other requests, uploading `'Ada\n'`, awaiting `sent`, selecting `'nato'`, then selecting `'custom'`, and calling `release()`).
- After `release()`:
  - Remove the racy intermediate `expect.poll(async () => (await settings(page)).lead_name_list).toBe('custom')` and `await page.waitForTimeout(300)`.
  - Wait for the page-side settlement signal: `await expect(page.locator('.lead-names-custom .note')).toHaveText('1 name: Ada', { timeout: 15000 })`. (In `viewer/pages/settings.js:807,821-828,834-864`, the upload path writes `'Saved. 1 name: Ada'` only when its ticket is latest — which it is not here — and `showLeadNames()` only writes exact `'1 name: Ada'` once the final corrective `custom` save finishes and `settleLeadChoice(true)` settles.)
  - Keep the final assertions unchanged:
    - `await expect(select).toHaveValue('custom')`
    - `await expect(page.getByLabel('Upload lead names')).toBeVisible()`
    - `expect((await settings(page)).lead_name_list).toBe('custom')`
  - Unroute `**/settings/preferences` in a `finally` block (or after assertions).

**Validation:**
```bash
npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --project=chromium -g "Custom picked again during a slow upload and another save stays Custom" --repeat-each=5 --reporter=list
```

### 2. Five-tab phone layout test in Firefox (`viewer/test/app-settings.spec.js:1730-1744`)

In `test('with every provider on, a phone shows the open ladder without sideways scrolling', ...)`:

- Call `test.slow()` at the start of the test so Playwright's shared 30 s deadline (which includes `beforeEach` server startup and two navigations) is extended to 90 s under parallel load.
- After `await openPage(page, own, '/app/settings#models')`:
  - Assert the five provider tabs with a load-safe timeout: `await expect(page.getByRole('tab')).toHaveCount(5, { timeout: 15000 })`.
- Keep all subsequent assertions (opening the lead ladder, switching to Custom, checkbox visibility, `noSideScroll`, `.ladder` vertical stacking, switching to Claude and Antigravity tabs and checking `noSideScroll`) unchanged.

**Validation:**
```bash
npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --project=firefox -g "with every provider on, a phone shows the open ladder without sideways scrolling" --repeat-each=5 --reporter=list
```

### 3. Live-refresh rollback tests and `holdNextRead` (`viewer/test/app-settings.spec.js:29,1751,1763,1791-1808,2024-2066,2188-2203`)

#### 3a. Probe bypass on `settings(page)` (`:29`)
- Update `settings(page)` to pass `{ headers: { 'x-wc-test-probe': '1' } }` to `fetch('/wheelchair/api/settings', ...)`.

#### 3b. Startup readiness in `live refresh`'s `open(page, hash)` (`:1763`)
- Update `open` in `test.describe('live refresh', ...)` to:
  ```js
  const open = async (page, hash) => {
    await openPage(page, own, '/app/settings#' + hash);
    await expect(page.locator(`.catview[data-category="${hash}"]`)).toBeVisible({ timeout: 15000 });
  };
  ```
- This guarantees startup's `GET /wheelchair/api/settings` has completed and `renderCategory()` has inserted the requested category container (it does not fire when startup falls into `#error`), so `holdNextRead(page)` cannot accidentally capture the startup read. (Startup tolerates `/settings/revision` failure and paints blocks synchronously after inserting `.catview`; individual controls are still awaited by each test's locators.)

#### 3c. Deterministic `holdNextRead(page)` (`:1791-1808`)
- Maintain a monotonic counter `heldReadSeq` (in `live refresh` scope) and an `activeUnblockers` array cleaned up in `test.afterEach` **before** `await page.unrouteAll({ behavior: 'ignoreErrors' })` (awaiting each unblocker with `.catch(() => {})` and clearing the array).
- Inside `holdNextRead(page)`:
  1. Allocate a unique token `const token = String(++heldReadSeq)`.
  2. Install an idempotent, test-only `window.fetch` wrapper in the page (via `page.evaluate`):
     - Stores `window.__wcHeldSettled = window.__wcHeldSettled || {}`.
     - Wraps `window.fetch` once per document (`window.__wcFetchWrapped`).
     - When a `fetch` response carries header `x-wc-held-read` (non-empty `id`), wraps `res.json` on that `Response` instance so that `origJson(...args).finally(() => { setTimeout(() => { window.__wcHeldSettled[id] = true; }, 0); })` schedules a browser macrotask after `res.json()` settles. Because the browser drains the microtask queue before running the `setTimeout(..., 0)` task, `request()`'s `.catch(() => ({}))` and all nested `async`/`await` continuations in `viewer/pages/settings.js` (including `applySettingsSnapshot`, `readSettingsAfterWrite` loop retry initiation, `readReserved`, and `refreshDiffs`) complete before `window.__wcHeldSettled[id]` becomes `true`.
  3. Create two gates: `gate` (released by `release()`) and `followup` (released by `unblock()`), plus an `inFlight` array of promises tracking both the primary held request and any follow-up `GET /wheelchair/api/settings` requests, and a `followupCount` counter incremented when a follow-up request enters the route handler.
  4. Register `handler` on `page.route('**/api/settings', handler)`:
     - If `!isSettingsRead(req)` or `req.headers()['x-wc-test-probe'] === '1'`, return `route.fallback()` immediately.
     - If `taken` is already `true` (a subsequent non-probe page `GET /wheelchair/api/settings` arrived after capture — e.g. the 5 s poller firing while held, or `readSettingsAfterWrite()`'s retry GET after release):
       - Increment `followupCount` and push a tracked promise onto `inFlight` that awaits `followup` (if `!unblocked`), then forwards via `const res = await route.fetch(); await route.fulfill({ response: res });` (wrapping in `try/catch` so an aborted page during failure teardown does not reject).
     - Otherwise (first non-probe page `GET /wheelchair/api/settings`): set `taken = true` synchronously **before** `await route.fetch()` so the follow-up gate is closed from the moment of capture, and push a tracked promise onto `inFlight` that calls `const response = await route.fetch()`, sets `seen = true`, awaits `gate`, fulfills with `await route.fulfill({ response, headers: { ...response.headers(), 'x-wc-held-read': token } })`, and sets `delivered = true` (wrapping in `try/catch` for teardown safety).
  5. Define `unblock = async ({ expectFollowup = false } = {}) => { ... }`:
     - If `unblocked` is already `true`, return.
     - If `expectFollowup` is `true`, first `await expect.poll(() => followupCount, { timeout: 15000 }).toBeGreaterThanOrEqual(1)` so the expected retry GET (`readSettingsAfterWrite()` in `:2054`) has definitely entered the route handler before unblocking.
     - Set `unblocked = true`, call `release()` and `unblockGate()`, await `Promise.allSettled(inFlight)` so both the primary request and any held follow-ups finish before teardown, and then call `await page.unroute('**/api/settings', handler)`.
     - Push `() => unblock()` onto `activeUnblockers` so failure teardown always releases and awaits in-flight requests before `unrouteAll` and `own.server.stop()`.
  6. Return `{ held, release, unblock }`:
     - `held()`: `expect.poll(() => seen, { timeout: 15000 }).toBe(true)`.
     - `release()`: calls `release()`, awaits `expect.poll(() => delivered, { timeout: 15000 }).toBe(true)`, then awaits `expect.poll(() => page.evaluate((tok) => Boolean(window.__wcHeldSettled?.[tok]), token), { timeout: 15000 }).toBe(true)`. Remove `await page.waitForTimeout(400)`.
     - `unblock`: the `unblock` function above.

#### 3d. Callers of `holdNextRead(page)` (`:2024`, `:2040`, `:2054`, `:2188`)
Call `test.slow()` at the start of each of the four tests so each has a 90 s overall test deadline under parallel load:

- `:2024` (`a refresh read that lands after a save never undoes it`):
  - Install `const read = await holdNextRead(page)` **before** `await prefs(page, { tool_steps: 'hide' })` (so a 5 s poll tick cannot race past the gate).
  - Keep `tick(page)`, `read.held()`, saving `'Mine'`, waiting for `'Saved'`, `blur()`, `read.release()`, and the single-shot assertions (`inputValue() === 'Mine'`, `banner` count `0`).
  - Call `await read.unblock()` after the single-shot assertions.
- `:2040` (`a late reserved-provider read never undoes a balancing save`):
  - Keep existing flow (startup readiness is now guaranteed by `open(page, 'models')`), and call `await read.unblock()` after the single-shot assertions.
- `:2054` (`a late model re-read never undoes a newer save`):
  - Keep existing flow (startup readiness is now guaranteed by `open(page, 'models')`; `settings(page)` at `:2061` bypasses the follow-up gate via `x-wc-test-probe: 1`), use `{ timeout: 15000 }` on the `:2061` `expect.poll`, and call `await read.unblock({ expectFollowup: true })` after the single-shot assertions so `readSettingsAfterWrite()`'s retry GET is captured and completes cleanly before teardown.
- `:2188` (`a late legacy notice re-read never undoes a newer save`):
  - Keep existing flow (`settings(page)` at `:2198` bypasses the follow-up gate via `x-wc-test-probe: 1`), use `{ timeout: 15000 }` on `.m-legacy` visibility and the `:2198` `expect.poll`, and call `await read.unblock()` after the single-shot assertion.

**Validation:**
```bash
# Single-file regression check across Chromium and Firefox
npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --reporter=list

# Parallel-load repeatability check: 3 concurrent Chromium+Firefox runs (6 browser workers total), 5 repeats each of all 6 fixed tests, with distinct --output dirs
(
  out="$(mktemp -d)"
  trap 'rm -rf "$out"' EXIT
  pids=()
  for i in 1 2 3; do
    npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --project=chromium --project=firefox --output "$out/run-$i" -g "Custom picked again during a slow upload and another save stays Custom|with every provider on, a phone shows the open ladder without sideways scrolling|a refresh read that lands after a save never undoes it|a late reserved-provider read never undoes a balancing save|a late model re-read never undoes a newer save|a late legacy notice re-read never undoes a newer save" --repeat-each=5 --reporter=list &
    pids+=($!)
  done
  fail=0
  for pid in "${pids[@]}"; do wait "$pid" || fail=1; done
  exit "$fail"
)
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Single-file `--repeat-each=5` runs on a quiet machine (2 workers) do not recreate parallel load from `IDEA.md`. | upheld | Logged D10 and added a 3-process concurrent Chromium+Firefox validation command (6 browser workers total, 5 repeats each) covering all 6 fixed tests. |
| intent | major | D2 only raises expect timeouts to 15 s without handling Playwright's shared 30 s test deadline (and `#loading` is removed synchronously with rendering tabs). | upheld | Logged D8: added `test.slow()` (90 s test deadline) to all 6 affected tests and dropped the redundant `#loading` check in §2. |
| intent | minor | D1's 3-PUT tracking and exact-3-PUT assertion test an implementation detail; `.lead-names-custom .note` showing `'1 name: Ada'` already proves the corrective save settled. | upheld | Logged D7 and simplified §1 to wait on `.lead-names-custom .note` without asserting PUT count. |
| intent | minor | Spec omits `node test-support/pick-tests.js --base <commit>` named in `CONTRIBUTING.md:77`. | declined | `pick-tests.js` is the helper that prints commands for verifiers/workers (`AGENTS.md`, `CONTRIBUTING.md:77`), not a test command itself; targeted Playwright commands for `viewer/test/app-settings.spec.js` are already listed, and whole-suite runs are handled by the pre-push full run (`repo-law.md`). |
| mechanics | minor | Spec raises individual waits without budgeting for Playwright's shared 30 s test deadline across setup, navigations, and waits. | upheld | Logged D8: added `test.slow()` to all 6 affected tests (`:561`, `:1730`, `:2024`, `:2040`, `:2054`, `:2188`). |
| mechanics | minor | Removing `#loading` also signals startup failure (`viewer/pages/settings.js:3540-3542`); `open(page, hash)` should wait for the rendered category instead. | upheld | Logged D9: updated `live refresh`'s `open(page, hash)` to wait for `.catview[data-category="${hash}"]` visibility (`viewer/pages/settings.js:3446`). |
| mechanics | minor | `unblock()` opens the follow-up gate and unroutes while the model retry GET may still be pending, letting `afterEach` stop the server before it finishes. | upheld | Logged D10: updated `holdNextRead` to track in-flight follow-up requests and await `Promise.allSettled(inFlightFollowups)` inside `unblock()` before unrouting. |
| mechanics | minor | Repeat commands run in isolation and do not test under parallel load. | upheld | Logged D10 and added the 3-process concurrent Chromium+Firefox parallel-load validation command. |

### Round 2 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- §1 & D7: simplified slow-upload test to keep the existing upload-holding route and wait directly on `.lead-names-custom .note` (`'1 name: Ada'`, 15 s timeout), removing the 3-PUT tracking and exact-count assertion; added `test.slow()`.
- §2, §3 & D8: added `test.slow()` (90 s test deadline) to all 6 affected tests (`:561`, `:1730`, `:2024`, `:2040`, `:2054`, `:2188`); removed the redundant `#loading` check in §2.
- §3b & D9: changed `live refresh`'s `open(page, hash)` readiness wait from `#loading` removal to `.catview[data-category="${hash}"]` visibility.
- §3c & D10: updated `holdNextRead(page)` to track in-flight follow-up `GET /wheelchair/api/settings` requests and await `Promise.allSettled(inFlightFollowups)` inside `unblock()` before unrouting.
- Validation & D10: added a 3-process concurrent Chromium+Firefox parallel-load validation command (6 browser workers total, 5 repeats each) covering all 6 fixed tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | minor | `inFlightFollowups` only waits for follow-ups already registered when `unblock()` runs, and failure cleanup leaves the primary handler untracked. | upheld | Updated §3c/§3d: track both primary and follow-up requests in `inFlight`, and add `expectFollowup: true` on `:2054`'s `read.unblock({ expectFollowup: true })` so the model retry GET is guaranteed to enter and complete before teardown. |
| mechanics | minor | The 3 concurrent Playwright processes share `test-results/`, so one run can delete another's failure artifacts. | upheld | Updated Validation: pass a distinct `--output "$out/run-$i"` temp directory per process (cleaned up on exit). |
| mechanics | minor | §3b overstates the readiness guarantee (startup tolerates revision-read failure and inserts `.catview` before painting blocks). | upheld | Clarified §3b prose to state accurately that `.catview[data-category="${hash}"]` confirms startup's `/settings` fetch completed and `renderCategory()` ran without firing on `#error`. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Implement Spec §1, §2, §3a–3d to stabilize the six flaky Settings browser tests under parallel load | `viewer/test/app-settings.spec.js` | standard / gpt-6.1-terra | `wc-cfef085b7bc2-worker` | Chromium slow-upload ×5, Firefox phone layout ×5, full `app-settings.spec.js`, 3× concurrent Chromium+Firefox ×5 | done |

## Log

- 2026-11-29: Confirmed `IDEA.md`, created `PLAN.md` from `MAP.md` and `docs/maps/settings-browser-timing.md`, checked `session leads` (no overlapping active threads). All fixes are direct root-cause defaults (D1–D6); Open Questions and Watch List are empty. Set `status: ready-for-review` for Round 1 silent review.
- 2026-11-29: Triaged Round 1 (7 counted findings: 2 major, 5 minor; 1 minor declined). Updated Spec §1–§3 and Validation, logged D7–D10; starting Round 2.
- 2026-11-29: Round 2 clean (0 blocking, 0 major; 3 minor mechanics findings upheld and resolved; intent lens clean). Added Spec Mermaid diagram, set `status: approved`, ran Ready check (`wc.js session list` ok, `review_families: both`, `codex/preflight.sh`: token fresh 224h remaining), and posted approval card.
- 2026-11-30 — T1 accepted (band: scout): stabilized all six Settings browser tests in `viewer/test/app-settings.spec.js`; scout found no deviations or un-dictated choices, and all four Spec validation commands (including 3× concurrent Chromium+Firefox ×5) passed.

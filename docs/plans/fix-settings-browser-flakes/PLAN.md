---
slug: fix-settings-browser-flakes
status: ready-for-review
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
| D1 | Fix the slow-upload test (`viewer/test/app-settings.spec.js:561-583`) by tracking all three serialized `PUT /settings/preferences` requests in the route handler and waiting for the third (`custom` without `lead_names`) to settle on the page (`.lead-names-custom .note` showing `'1 name: Ada'`) with a 15 s timeout, removing the fixed 300 ms sleep. | `expect.poll` on `lead_name_list === 'custom'` can pass on the first upload PUT before the queued `nato` PUT and corrective `custom` PUT run (`viewer/pages/settings.js:834-863`). `.lead-names-custom .note` is only updated to `'1 name: Ada'` by `showLeadNames()` after the third PUT completes and `settleLeadChoice(true)` clears `leadSaves.choice`. | defaulted |
| D2 | Fix the five-tab phone layout test (`viewer/test/app-settings.spec.js:1730-1744`) by waiting for startup's `#loading` element to disappear and giving the five-tab assertion a 15 s timeout. | `openPage` waits only for document navigation, not for `settings.js`'s startup `GET /settings` + `GET /settings/revision` and `renderCategory()` (`viewer/pages/settings.js:3529-3535`). Under parallel Firefox load, cold startup plus initial render can exceed Playwright's default 5 s expect timeout. | defaulted |
| D3 | Wait for `#loading` to disappear (15 s timeout) inside `live refresh`'s `open(page, hash)` helper (`viewer/test/app-settings.spec.js:1763`), and in `:2024` install `holdNextRead(page)` before `prefs(page, { tool_steps: 'hide' })`. | Without waiting for initial render, `holdNextRead(page)` can capture startup's `GET /wheelchair/api/settings` in `:2040` and `:2054`, preventing `#bal-leave` or `Claude standard model` from ever rendering. Installing `holdNextRead` before `prefs()` in `:2024` prevents a 5 s poll tick from racing ahead of the gate. | defaulted |
| D4 | Add a test-only `x-wc-test-probe: 1` request header to `settings(page)` (`viewer/test/app-settings.spec.js:29`) and make `holdNextRead(page)` bypass requests carrying that header via `route.fallback()`. | Test assertions in `:2061` and `:2198` call `settings(page)` between `read.held()` and `read.release()`. Bypassing probes ensures they are never captured, never blocked by the follow-up gate, and never confused with page reads. | defaulted |
| D5 | In `holdNextRead(page)` (`viewer/test/app-settings.spec.js:1791-1808`), close a follow-up gate on capture (not at `release()`) for all subsequent non-probe `GET /wheelchair/api/settings` requests, stamp the fulfilled held response with a unique `x-wc-held-read` header, track page-side settlement via a test-only `window.fetch` wrapper that marks the token settled in a `setTimeout(..., 0)` macrotask after `res.json().finally(...)`, remove the fixed 400 ms sleep, and expose `unblock()` (called after the single-shot rollback assertions in all four tests and in `afterEach`). | Closing the follow-up gate on capture stops both the 5 s poller (while held) and `readSettingsAfterWrite()`'s retry GET (after release) from landing and masking a rollback. A unique response header isolates the held read from any other fetch. Scheduling settlement in `setTimeout(..., 0)` after `res.json().finally(...)` guarantees `request()`'s `.catch()` and all nested async/await microtask continuations (`applySettingsSnapshot`, etc.) finish before `release()` returns. Calling `unblock()` after assertions (and in `afterEach`) lets held follow-up requests complete cleanly before teardown. | defaulted |
| D6 | No production changes to `viewer/pages/settings.js` unless verification proves a production defect; no mockups (test-only change). | `MAP.md` and `docs/maps/settings-browser-timing.md` confirm explicit generation and revision guards are already in place (`viewer/pages/settings.js:122-135,162-165,187-212`). | defaulted |

## Spec

All edits are confined to `viewer/test/app-settings.spec.js`. Production files (including `viewer/pages/settings.js`) and `viewer/test/firefox-specs.js` are not modified.

### 1. Slow upload test in Chromium (`viewer/test/app-settings.spec.js:561-583`)

In `test('Custom picked again during a slow upload and another save stays Custom', ...)`:

- Keep the existing setup (`openPage`, `clearLeadNames`, selecting `'custom'`, uploading `'Ada\n'` while holding the upload PUT, selecting `'nato'`, then selecting `'custom'`).
- In the `**/settings/preferences` route handler:
  - Record each `PUT` request's parsed JSON body in order (or track the three expected stages: (1) upload PUT containing `lead_names`, (2) `nato` PUT with `lead_name_list === 'nato'`, (3) corrective `custom` PUT with `lead_name_list === 'custom'` and no `lead_names`).
  - Hold stage (1) until `release()` as today; continue stages (2) and (3) normally, and track when stage (3)'s response finishes (e.g. via `route.fetch()` + `route.fulfill({ response })`, or `page.waitForResponse` for the 3rd PUT matching `lead_name_list === 'custom'` without `lead_names` after the `nato` PUT).
- After `release()`:
  - Wait for the 3rd PUT (`{ lead_name_list: 'custom' }` without `lead_names`, sent after the `nato` PUT) to complete on the network (15 s timeout).
  - Wait for the page-side settlement signal: `await expect(page.locator('.lead-names-custom .note')).toHaveText('1 name: Ada', { timeout: 15000 })`. (In `viewer/pages/settings.js:834-864`, PUT #1 returns early without calling `showLeadNames()`, PUT #2 queues PUT #3 and returns before `showLeadNames()`, and PUT #3 calls `settleLeadChoice(true)` → `showLeadNames()`, which updates `.lead-names-custom .note` to `'1 name: Ada'`.)
  - Remove `await page.waitForTimeout(300)` and the racy intermediate `expect.poll` on `lead_name_list === 'custom'`.
  - Keep the final assertions unchanged:
    - `await expect(select).toHaveValue('custom')`
    - `await expect(page.getByLabel('Upload lead names')).toBeVisible()`
    - `expect((await settings(page)).lead_name_list).toBe('custom')`
  - Assert that exactly 3 `PUT /settings/preferences` requests occurred during the test (upload, `nato`, corrective `custom`).
  - Unroute `**/settings/preferences` cleanly when done (or via `try/finally`).

**Validation:**
```bash
npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --project=chromium -g "Custom picked again during a slow upload and another save stays Custom" --repeat-each=5 --reporter=list
```

### 2. Five-tab phone layout test in Firefox (`viewer/test/app-settings.spec.js:1730-1744`)

In `test('with every provider on, a phone shows the open ladder without sideways scrolling', ...)`:

- After `await openPage(page, own, '/app/settings#models')`:
  - Wait for initial Settings data load and render to complete: `await expect(page.locator('#loading')).toHaveCount(0, { timeout: 15000 })`.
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
- Update `open` in `test.describe('live refresh', ...)` to await `openPage(page, own, '/app/settings#' + hash)` and then `await expect(page.locator('#loading')).toHaveCount(0, { timeout: 15000 })`.
- This guarantees startup's `GET /wheelchair/api/settings` and `GET /wheelchair/api/settings/revision` have completed and the initial category has rendered before any test installs `holdNextRead(page)`.

#### 3c. Deterministic `holdNextRead(page)` (`:1791-1808`)
- Maintain a monotonic counter `heldReadSeq` (in `live refresh` scope) and an `activeUnblockers` array cleaned up in `test.afterEach` **before** `await page.unrouteAll({ behavior: 'ignoreErrors' })` (calling each unblocker with `.catch(() => {})` and clearing the array).
- Inside `holdNextRead(page)`:
  1. Allocate a unique token `const token = String(++heldReadSeq)`.
  2. Install an idempotent, test-only `window.fetch` wrapper in the page (via `page.evaluate`):
     - Stores `window.__wcHeldSettled = window.__wcHeldSettled || {}`.
     - Wraps `window.fetch` once per document (`window.__wcFetchWrapped`).
     - When a `fetch` response carries header `x-wc-held-read` (non-empty `id`), wraps `res.json` on that `Response` instance so that `origJson(...args).finally(() => { setTimeout(() => { window.__wcHeldSettled[id] = true; }, 0); })` schedules a browser macrotask after `res.json()` settles. Because the browser drains the microtask queue before running the `setTimeout(..., 0)` task, `request()`'s `.catch(() => ({}))` and all nested `async`/`await` continuations in `viewer/pages/settings.js` (including `applySettingsSnapshot`, `readSettingsAfterWrite` loop retry initiation, `readReserved`, and `refreshDiffs`) complete before `window.__wcHeldSettled[id]` becomes `true`.
  3. Create two gates: `gate` (released by `release()`) and `followup` (released by `unblock()`).
  4. Register `handler` on `page.route('**/api/settings', handler)`:
     - If `!isSettingsRead(req)` or `req.headers()['x-wc-test-probe'] === '1'`, return `route.fallback()` immediately.
     - If `taken` is already `true` (a subsequent non-probe page `GET /wheelchair/api/settings` arrived after capture — e.g. the 5 s poller firing while held, or `readSettingsAfterWrite()`'s retry GET after release): if `!unblocked`, `await followup`; then return `route.fallback()`.
     - Otherwise (first non-probe page `GET /wheelchair/api/settings`): set `taken = true` synchronously **before** `await route.fetch()` so the follow-up gate is closed from the moment of capture. Call `const response = await route.fetch()`, set `seen = true`, `await gate`, fulfill with `await route.fulfill({ response, headers: { ...response.headers(), 'x-wc-held-read': token } })`, and set `delivered = true`.
  5. Define `unblock = async () => { if (unblocked) return; unblocked = true; release(); unblockGate(); await page.unroute('**/api/settings', handler); }` and push `unblock` onto `activeUnblockers`.
  6. Return `{ held, release, unblock }`:
     - `held()`: `expect.poll(() => seen, { timeout: 15000 }).toBe(true)`.
     - `release()`: calls `release()`, awaits `expect.poll(() => delivered, { timeout: 15000 }).toBe(true)`, then awaits `expect.poll(() => page.evaluate((tok) => Boolean(window.__wcHeldSettled?.[tok]), token), { timeout: 15000 }).toBe(true)`. Remove `await page.waitForTimeout(400)`.
     - `unblock`: the `unblock` function above.

#### 3d. Callers of `holdNextRead(page)` (`:2024`, `:2040`, `:2054`, `:2188`)
- `:2024` (`a refresh read that lands after a save never undoes it`):
  - Install `const read = await holdNextRead(page)` **before** `await prefs(page, { tool_steps: 'hide' })` (so a 5 s poll tick cannot race past the gate).
  - Keep `tick(page)`, `read.held()`, saving `'Mine'`, waiting for `'Saved'`, `blur()`, `read.release()`, and the single-shot assertions (`inputValue() === 'Mine'`, `banner` count `0`).
  - Call `await read.unblock()` after the single-shot assertions.
- `:2040` (`a late reserved-provider read never undoes a balancing save`):
  - Keep existing flow (startup readiness is now guaranteed by `open(page, 'models')`), and call `await read.unblock()` after the single-shot assertions.
- `:2054` (`a late model re-read never undoes a newer save`):
  - Keep existing flow (startup readiness is now guaranteed by `open(page, 'models')`; `settings(page)` at `:2061` bypasses the follow-up gate via `x-wc-test-probe: 1`), use `{ timeout: 15000 }` on the `:2061` `expect.poll`, and call `await read.unblock()` after the single-shot assertions so `readSettingsAfterWrite()`'s retry GET completes cleanly before teardown.
- `:2188` (`a late legacy notice re-read never undoes a newer save`):
  - Keep existing flow (`settings(page)` at `:2198` bypasses the follow-up gate via `x-wc-test-probe: 1`), use `{ timeout: 15000 }` on `.m-legacy` visibility and the `:2198` `expect.poll`, and call `await read.unblock()` after the single-shot assertion.

**Validation:**
```bash
npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --project=firefox -g "a refresh read that lands after a save never undoes it|a late reserved-provider read never undoes a balancing save|a late model re-read never undoes a newer save|a late legacy notice re-read never undoes a newer save" --repeat-each=5 --reporter=list
npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --reporter=list
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** *(pending start)*

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-29: Confirmed `IDEA.md`, created `PLAN.md` from `MAP.md` and `docs/maps/settings-browser-timing.md`, checked `session leads` (no overlapping active threads). All fixes are direct root-cause defaults (D1–D6); Open Questions and Watch List are empty. Set `status: ready-for-review` for Round 1 silent review.

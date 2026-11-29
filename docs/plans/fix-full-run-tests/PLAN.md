---
slug: fix-full-run-tests
status: ready-for-review
created: 2026-11-29
---

# Fix failing and flaky tests blocking full runs

**Idea:** `IDEA.md` — fix the deterministic test failures already broken on `main` and the flaky tests under parallel load across `sudo-helper`, `machine`, and `viewer` so `test-support/full-run.sh` completes cleanly without baseline exemptions.

## Open Questions

*(None — every fix has a direct, root-cause default recorded in the Decision Log.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Fix `sudo-helper/install.sh` by setting `umask 022` and explicitly passing `"$dir"` to `install -d -m 0755`, and cover `umask 0002` in `sudo-helper/test/install-test.sh`. | Intermediate parent `$dir` inherits `0775` under `umask 0002` when only `"$dir/static"` is passed to `install -d -m 0755`. Fixing the installer directly resolves a real permission defect; testing under `umask 0002` prevents regressions on `0022` hosts. | defaulted |
| D2 | Restore `process.env` in-place in `machine/test/aside-turns.test.js` instead of reassigning `process.env = old`. | On Node 26, replacing the `process.env` object reference breaks subsequent default-environment `spawnSync` calls (`resolveCli` in `connectors/pi/machine.js:16`), making later tests in the same file fail to see updated `PATH`/env vars. | defaulted |
| D3 | Include `path.dirname(process.execPath)` in the fixture `PATH` in `machine/test/harness-install.test.js`. | The fixture restricts `PATH` to `$bin:/usr/bin:/bin`, omitting `node` on hosts where Node lives outside `/usr/bin`, so `harness-install.js:94` exits 1 before reaching the overridden OpenRouter `curl` recipe (exit 22). | defaulted |
| D4 | Create a fake `kimi` executable in the `'new login clears previous result and uses exact target'` test in `machine/test/kimi.test.js`. | `machine/service.js:1896` requires `resolveCli` to find `kimi` before starting tmux login; the other tests in `kimi.test.js` already create a fake `kimi` binary, and this test was missing it. | defaulted |
| D5 | Initialize the test bare origin repository on branch `main` in `viewer/test/app-slug.test.js` regardless of the host's `init.defaultBranch`. | `findPlanSlugs` defaults to `main` when the branch argument is omitted; the test fixture relied on the host's default branch (`master` on this machine), causing `origin/main` lookups to return `[]`. | defaulted |
| D6 | Fix `viewer/test/server.test.js:579` to reapply whichever concurrent write received `409` instead of always reapplying `right`. | The server mutex works as intended; when `right` wins the race and `left` gets `409`, reapplying `right` cannot restore `left`, causing `null !== 'left'` under parallel load. | defaulted |
| D7 | Fix synchronization races in `viewer/test/app-settings.spec.js` (`:561`, `:1730`, and `live refresh` `:2024-:2066`) rather than loosening assertions or changing production code. | All three browser flakes stem from test synchronization: `:561` polls too early and sleeps 300 ms instead of waiting for all three serialized `PUT /settings/preferences` requests; `:1730` uses a 5 s default timeout on cold Firefox startup without waiting for initial settings load; `live refresh` installs `holdNextRead` before the initial `GET /wheelchair/api/settings` finishes and renders, starving `#bal-leave` and `Claude standard model`. | defaulted |

## Spec

### 1. `sudo-helper`: deterministic `0755` directory permissions under `umask 0002`

- **Files:** `sudo-helper/install.sh`, `sudo-helper/test/install-test.sh`
- **Behavior:**
  - In `sudo-helper/install.sh`, set `umask 022` immediately after `set -euo pipefail`, and include `"$dir"` explicitly in the `install -d -m 0755` call: `install -d -m 0755 "$dir" "$dir/static" "${config%/*}" "${unit%/*}"`.
  - Keep all existing explicit file modes (`0644` for `helper.py`, `static/*`, `$config`, `$unit`) unchanged.
  - In `sudo-helper/test/install-test.sh`, run the install under `umask 0002` (for example in a subshell `(umask 0002; ...)` or setting `umask 0002` in the test script before invoking `install.sh`) so the `0755` directory mode assertion covers non-`0022` umasks on every host.
- **Validation:**
  - `bash sudo-helper/test/install-test.sh`
  - `(umask 0002 && bash sudo-helper/test/install-test.sh)`

### 2. `machine/test/aside-turns.test.js`: in-place `process.env` restoration

- **Files:** `machine/test/aside-turns.test.js`
- **Behavior:**
  - Replace every `process.env = old` (or similar reference reassignment) in `machine/test/aside-turns.test.js` with an in-place restore helper that:
    1. deletes every key currently in `process.env` that was not in the saved snapshot, and
    2. assigns each key from the saved snapshot back onto `process.env`.
  - Do not alter the test assertions or production code in `machine/lib/aside-turns.js` or `connectors/pi/machine.js`.
- **Edge cases:**
  - Ensure restoration runs in `finally` (or `t.after`) so an earlier failing assertion still restores `process.env` cleanly.
  - Verify `process.env` is never reassigned anywhere else in `machine/test/aside-turns.test.js`.
- **Validation:**
  - `node --test machine/test/aside-turns.test.js`

### 3. `machine/test/harness-install.test.js`: include current Node binary directory in fixture `PATH`

- **Files:** `machine/test/harness-install.test.js`
- **Behavior:**
  - When building the restricted fixture `PATH` (`machine/test/harness-install.test.js:18-22`), include `path.dirname(process.execPath)` (after the fixture `$bin` directory and before `/usr/bin:/bin`, e.g., `[bin, path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter)`).
  - Keep the fixture `$bin` first so the test's fake `curl` (exit 22) and other shims take precedence, while `harness-install.js:94` can still execute `node` on hosts where Node is not in `/usr/bin`.
- **Validation:**
  - `node --test machine/test/harness-install.test.js`

### 4. `machine/test/kimi.test.js`: provide fake `kimi` executable in login test

- **Files:** `machine/test/kimi.test.js`
- **Behavior:**
  - In `'new login clears previous result and uses exact target'` (`machine/test/kimi.test.js:166-190`), create a fake executable `kimi` script (mode `0o755`) in the test's temporary bin directory on `PATH`, matching the pattern already used by the preceding tests (`machine/test/kimi.test.js:151-163`), so `resolveCli` succeeds and the test exercises the login/tmux assertions instead of failing with HTTP 409.
- **Validation:**
  - `node --test machine/test/kimi.test.js`

### 5. `viewer/test/app-slug.test.js`: force `main` default branch in fixture repository

- **Files:** `viewer/test/app-slug.test.js`
- **Behavior:**
  - In the fixture setup (`viewer/test/app-slug.test.js:17-32`), initialize the bare `origin` repository on branch `main` (e.g., `git init -q --bare -b main origin`) and ensure the initial working-repo commit is created on and pushed to `main` (e.g., `git init -q -b main` or `git -c init.defaultBranch=main`), so `origin/main` exists regardless of the host's global `init.defaultBranch` setting.
  - Keep all ten tests and their assertions unchanged.
- **Validation:**
  - `node --test viewer/test/app-slug.test.js`
  - `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=init.defaultBranch GIT_CONFIG_VALUE_0=master node --test viewer/test/app-slug.test.js`

### 6. `viewer/test/server.test.js`: reapply the losing write on `409` retry

- **Files:** `viewer/test/server.test.js`
- **Behavior:**
  - In `'the global write lock serializes concurrent writes and retry retains both changes'` (`viewer/test/server.test.js:579-602`):
    - Assert that exactly one of `[a, b]` returned `200` and the other returned `409`.
    - Identify which request lost: if `a.status === 409`, `stale = a` and the lost change is `entry(retry, 'gather').note = 'left'`; otherwise `stale = b` and the lost change is `entry(retry, 'inspect').note = 'right'`.
    - Fetch the current graph, apply the **loser's** change to `retry`, `PUT` it with `stale.body.hash`, assert `200`, and assert both `gather.note === 'left'` and `inspect.note === 'right'`.
- **Validation:**
  - `node --test viewer/test/server.test.js`

### 7. `viewer/test/app-settings.spec.js`: remove load-sensitive test synchronization races

- **Files:** `viewer/test/app-settings.spec.js`
- **Behavior:**
  - **Slow upload test (`:561`, `'Custom picked again during a slow upload and another save stays Custom'`):**
    - In the `**/settings/preferences` route handler, `await held; await route.continue();` directly instead of fire-and-forget `held.then(() => route.continue())`.
    - Track the three expected serialized `PUT /wheelchair/api/settings/preferences` requests/responses after `release()`:
      1. the held upload (`lead_names` present, `lead_name_list: 'custom'`),
      2. the queued `'nato'` save (`lead_name_list: 'nato'`), and
      3. the follow-up `'custom'` save triggered by `settleLeadChoice` (`lead_name_list: 'custom'`, without `lead_names`).
    - Wait for all three `PUT` responses to finish (with `{ timeout: 15000 }`) rather than polling `settings(page)` (which can match request 1 early or time out at 5 s under load) and sleeping a fixed 300 ms. Then verify the select value is `'custom'`, the upload control is visible, and `(await settings(page)).lead_name_list === 'custom'`.
  - **Five-tab phone test (`:1730`, `'with every provider on, a phone shows the open ladder without sideways scrolling'`):**
    - Wait for the initial `GET /wheelchair/api/settings` response to finish during/after `openPage(page, own, '/app/settings#models')` (with `{ timeout: 15000 }`) and give the initial `toHaveCount(5)` assertion `{ timeout: 15000 }` so cold Firefox startup under parallel load does not trip the default 5 s assertion timeout.
  - **Live-refresh tests (`test.describe('live refresh')`, `:1749-:2066`, specifically `:2024`, `:2040`, `:2054`):**
    - Update `open(page, hash)` (`:1763`) so it attaches `page.waitForResponse((r) => isSettingsRead(r.request()), { timeout: 15000 })` **before** calling `openPage(page, own, '/app/settings#' + hash)`, awaits that response's `.finished()`, and waits for the opened section's UI to be rendered (e.g., `#sections` visible and the target section's active panel/control visible, such as `userName(page)` for `'you'`, `page.getByLabel('Claude standard model', { exact: true })` for `'models'`, or the section's heading/panel for other hashes) before returning.
    - This guarantees the initial page-load `GET /wheelchair/api/settings` has completed and rendered before any test installs `holdNextRead(page)`, so `holdNextRead` only ever intercepts the intended subsequent refresh/re-read GET and never stalls initial rendering of `#bal-leave` or `Claude standard model`.
    - In `holdNextRead(page)` (`:1791-:1808`), ensure `release()` awaits `delivered` with `{ timeout: 15000 }`. Keep the single-read non-retried rollback assertions at `:2036`, `:2050`, `:2063-:2064` intact so real rollback bugs remain caught.
- **Non-goals:**
  - Do not remove `app-settings.spec.js` from `viewer/test/firefox-specs.js`.
  - Do not weaken any functional assertions or add production changes to `viewer/pages/settings.js` unless a real production bug is demonstrated.
- **Validation:**
  - `npm --prefix viewer run test:browser -- test/app-settings.spec.js`
  - `npm --prefix viewer run test:browser -- test/app-settings.spec.js -g "Custom picked again|with every provider on|a late reserved-provider read|a late model re-read" --repeat-each=3 --workers=4`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** pending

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

- 2026-11-29: Created PLAN.md from MAP.md and confirmed IDEA.md; all seven fixes had direct root-cause defaults (D1–D7), Open Questions and Watch List are empty, `session leads` showed no overlapping active threads. Set `status: ready-for-review` for Round 1 silent review.

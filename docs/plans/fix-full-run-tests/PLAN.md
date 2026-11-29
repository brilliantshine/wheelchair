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
| D3 | Include `path.dirname(process.execPath)` in the fixture `PATH` in `machine/test/harness-install.test.js`. *(Superseded by D8.)* | The fixture restricts `PATH` to `$bin:/usr/bin:/bin`, omitting `node` on hosts where Node lives outside `/usr/bin`, so `harness-install.js:94` exits 1 before reaching the overridden OpenRouter `curl` recipe (exit 22). | defaulted |
| D4 | Create a fake `kimi` executable in the `'new login clears previous result and uses exact target'` test in `machine/test/kimi.test.js`. | `machine/service.js:1896` requires `resolveCli` to find `kimi` before starting tmux login; the other tests in `kimi.test.js` already create a fake `kimi` binary, and this test was missing it. | defaulted |
| D5 | Initialize the test bare origin repository on branch `main` in `viewer/test/app-slug.test.js` regardless of the host's `init.defaultBranch`. *(Refined by D10.)* | `findPlanSlugs` defaults to `main` when the branch argument is omitted; the test fixture relied on the host's default branch (`master` on this machine), causing `origin/main` lookups to return `[]`. | defaulted |
| D6 | Fix `viewer/test/server.test.js:579` to reapply whichever concurrent write received `409` instead of always reapplying `right`. | The server mutex works as intended; when `right` wins the race and `left` gets `409`, reapplying `right` cannot restore `left`, causing `null !== 'left'` under parallel load. | defaulted |
| D7 | Fix synchronization races in `viewer/test/app-settings.spec.js` (`:561`, `:1730`, and `live refresh` `:2024-:2066`, `:2188`) rather than loosening assertions or changing production code. *(Refined by D11, D13.)* | The slow-upload, five-tab, and live-refresh browser flakes correspond to code-grounded synchronization hypotheses in `MAP.md`. Confirmed under full-run load via `Check Once Built` C1. | defaulted |
| D8 | Supersedes D3: add a fixture-local `node` shim in `$bin` returning `22.19.0` (matching `harness-install.test.js:79-84`). *(Refined by D12.)* | Putting `path.dirname(process.execPath)` on `PATH` would expose nvm's real `claude`/`codex` binaries and would still fail on Node 20 because Pi requires Node `>= 22.19.0`. | review-round-1 |
| D9 | In `sudo-helper/test/install-test.sh`, run the guard-refusal check against a fixture explicitly under a temp worktree path (`$tmp/home/.local/state/wheelchair/worktrees/fixture` with `HOME="$tmp/home"`) instead of `$repo/sudo-helper/install.sh`. | Running the refusal check against `$repo` fails in a canonical clone because `guard_canonical_clone` allows canonical checkouts. | review-round-1 |
| D10 | Parameterize `repoWithOldPlans(defaultBranch = 'main')` in `viewer/test/app-slug.test.js` and pass a non-`main` branch (`'trunk'`) in the no-track worktree test (`:78`). | Keeps the non-`main` `thread.default_branch` code path genuinely tested instead of letting it pass if `findSlug` hardcoded `main`. | review-round-1 |
| D11 | In `viewer/test/app-settings.spec.js`, have `holdNextRead.release()` block subsequent `GET /wheelchair/api/settings` and `/api/settings/revision` polls and arm slow-upload waiters before `release()`. *(Refined by D13.)* | Prevents a later poll from masking a rollback and prevents missing fast slow-upload responses. | review-round-1 |
| D12 | In `machine/test/harness-install.test.js:22`, set the fixture `PATH` to `${bin}:/usr/bin:/bin` (dropping `/usr/local/bin`) so a user-installed `/usr/local/bin/kimi` cannot break the negative Kimi lookup at line 38. | Standard POSIX utilities (`sh`, `sleep`, `chmod`, `true`) live in `/usr/bin:/bin`; dropping `/usr/local/bin` isolates the negative `kimi` lookup without affecting any shimmed tool. | review-round-2 |
| D13 | Use a test-only `window.fetch` wrapper in `viewer/test/app-settings.spec.js` to await page-side `res.json()` + microtask completion for both `:561` (3rd `PUT`) and `holdNextRead.release()`, add `unblock()` on `holdNextRead` called after the single-read rollback assertions, and include `:2188` (`a late legacy notice re-read`) in the repeated command and C1. | Animation frames have no causal link to `res.json()` and microtask handlers; a test-only `fetch` wrapper gives an exact causal completion signal with zero production edits, and `unblock()` lets any model-save retry GET finish cleanly after the rollback check. | review-round-2 |

## Spec

### 1. `sudo-helper`: deterministic `0755` directory permissions under `umask 0002` and canonical-clone-safe guard test

- **Files:** `sudo-helper/install.sh`, `sudo-helper/test/install-test.sh`
- **Behavior:**
  - In `sudo-helper/install.sh`, set `umask 022` immediately after `set -euo pipefail`, and include `"$dir"` explicitly in the `install -d -m 0755` call: `install -d -m 0755 "$dir" "$dir/static" "${config%/*}" "${unit%/*}"`.
  - Keep all existing explicit file modes (`0644` for `helper.py`, `static/*`, `$config`, `$unit`) unchanged.
  - In `sudo-helper/test/install-test.sh`:
    - Run the install under `umask 0002` (for example `(umask 0002; "$installer")` or setting `umask 0002` before invoking `"$installer"`) so the `0755` directory mode assertion covers non-`0022` umasks on every host.
    - Replace the guard-refusal check (`sudo-helper/test/install-test.sh:74-78`, which invokes `$repo/sudo-helper/install.sh`) with a fixture explicitly inside a worktree path recognized by `install/guard.sh:21-26`: copy `$tmp/tree` to `$tmp/home/.local/state/wheelchair/worktrees/fixture` and run `env -u WHEELCHAIR_ALLOW_WORKTREE HOME="$tmp/home" "$tmp/home/.local/state/wheelchair/worktrees/fixture/sudo-helper/install.sh"`, asserting exit code `3`. This passes in both linked worktrees and the canonical clone.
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

### 3. `machine/test/harness-install.test.js`: pin Node version probe with a fixture-local `node` shim and isolate `kimi` lookup

- **Files:** `machine/test/harness-install.test.js`
- **Behavior:**
  - In `'detached install routes persist through service restart and validate'` (`machine/test/harness-install.test.js:13-38`):
    - Restrict `PATH` to `${bin}:/usr/bin:/bin` (omitting `/usr/local/bin`) so neither nvm's `claude`/`codex` nor a user-installed `/usr/local/bin/kimi` can leak into the test, while keeping standard POSIX utilities (`sh`, `sleep`, `chmod`, `true`) available.
    - Write a fixture-local `node` shim into `$bin/node` (mode `0o755`) that responds to `-e` by printing `'22.19.0'` (matching the exact pattern in `machine/test/harness-install.test.js:79-84`), so `harness-install.js:94` passes its `>= 22.19.0` Node check on both Node 20 and Node 26 hosts regardless of where Node is installed, and proceeds to the overridden OpenRouter `curl` recipe (exit 22).
- **Validation:**
  - `node --test machine/test/harness-install.test.js`

### 4. `machine/test/kimi.test.js`: provide fake `kimi` executable in login test

- **Files:** `machine/test/kimi.test.js`
- **Behavior:**
  - In `'new login clears previous result and uses exact target'` (`machine/test/kimi.test.js:166-190`), create a fake executable `kimi` script (mode `0o755`) in the test's temporary bin directory on `PATH`, matching the pattern already used by the preceding tests (`machine/test/kimi.test.js:151-163`), so `resolveCli` succeeds and the test exercises the login/tmux assertions instead of failing with HTTP 409.
- **Validation:**
  - `node --test machine/test/kimi.test.js`

### 5. `viewer/test/app-slug.test.js`: force explicit fixture branch (`main` by default, non-`main` for no-track test)

- **Files:** `viewer/test/app-slug.test.js`
- **Behavior:**
  - Parameterize `repoWithOldPlans(defaultBranch = 'main')` (`viewer/test/app-slug.test.js:17-32`) so it initializes the bare `origin` repository on `defaultBranch` (e.g., `git init -q --bare -b ${defaultBranch} origin`) and creates/pushes the initial working-repo commit on `defaultBranch` (e.g., `git init -q -b ${defaultBranch}`), independent of the host's `init.defaultBranch` setting.
  - In `'finds a committed plan on a no-track worktree branch against origin/default'` (`viewer/test/app-slug.test.js:78`), call `repoWithOldPlans('trunk')` so the test continues to verify that `findSlug` honors a non-`main` `thread.default_branch`.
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
  - **Test-only page-side fetch completion tracker:**
    - Add a small test-only helper installed via `page.evaluate` that wraps `window.fetch` once per page: when a matching `fetch` resolves to `res`, it wraps `res.json()` so that after `res.json()` settles, a microtask continuation (`Promise.resolve().then(...)`) records that request's completion on a `window` tracker (capturing method, pathname, and request body if present). Because `viewer/pages/settings.js:111-119` parses every API response with `await res.json()` and then runs its state-update/DOM handler synchronously in the microtask continuation, awaiting this tracker gives a direct causal signal that the page has finished handling the response — with zero production code edits and zero fixed sleeps.
  - **Slow upload test (`:561`, `'Custom picked again during a slow upload and another save stays Custom'`):**
    - In the `**/settings/preferences` route handler, `await held; await route.continue();` directly instead of fire-and-forget `held.then(() => route.continue())`.
    - Install the page-side fetch tracker before `setInputFiles` (armed before `release()`) to track all three serialized `PUT /wheelchair/api/settings/preferences` completions inside the page:
      1. the held upload (`lead_names` present, `lead_name_list: 'custom'`),
      2. the queued `'nato'` save (`lead_name_list: 'nato'`), and
      3. the follow-up `'custom'` save triggered by `settleLeadChoice` (`lead_name_list: 'custom'`, without `lead_names`).
    - Call `release()`, then await the page-side tracker confirming all three `PUT` responses have settled and their microtask continuations have run (`{ timeout: 15000 }`), removing the brittle `expect.poll` + `waitForTimeout(300)`. Then assert `select` has value `'custom'`, the upload control is visible, and `(await settings(page)).lead_name_list === 'custom'`.
  - **Five-tab phone test (`:1730`, `'with every provider on, a phone shows the open ladder without sideways scrolling'`):**
    - Attach `page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/wheelchair/api/settings', { timeout: 15000 })` before `openPage(page, own, '/app/settings#models')`, await its `.finished()`, and give `expect(page.getByRole('tab')).toHaveCount(5, { timeout: 15000 })` so cold Firefox startup under parallel load does not trip the 5 s default deadline. (Verified under full-run load via `Check Once Built` C1.)
  - **Live-refresh tests (`test.describe('live refresh')`, `:1749-:2203`, covering all four `holdNextRead` callers `:2024`, `:2040`, `:2054`, `:2188`):**
    - Update `open(page, hash)` (`:1763`) so it attaches `page.waitForResponse((r) => isSettingsRead(r.request()), { timeout: 15000 })` **before** calling `openPage(page, own, '/app/settings#' + hash)`, awaits that response's `.finished()`, and waits for `#sections` and the opened section's rendered control to be visible (e.g., `userName(page)` for `'you'`, `page.getByLabel('Claude standard model', { exact: true })` for `'models'`, or the active section container for other hashes) before returning.
    - This guarantees the initial page-load `GET /wheelchair/api/settings` has completed and rendered before any test installs `holdNextRead(page)`, so `holdNextRead` never captures and stalls initial rendering of `#bal-leave` or `Claude standard model`.
    - Update `holdNextRead(page)` (`:1791-:1808`):
      - Install the page-side fetch tracker when `holdNextRead(page)` is called and snapshot the count of completed `GET /wheelchair/api/settings` calls at capture time.
      - When `release()` starts:
        1. Set `releasing = true` so any **subsequent** `GET /wheelchair/api/settings` or `GET /wheelchair/api/settings/revision` is held on a `resumeGate` (preventing a later poll or retry from repairing a rollback before the test's single-read assertion).
        2. Resolve `gate` to fulfill the held stale response.
        3. Await `delivered` (`{ timeout: 15000 }`) AND await the page-side fetch tracker confirming that the held `GET /wheelchair/api/settings` call's `res.json()` + microtask continuation has completed (`{ timeout: 15000 }`) — replacing the fixed 400 ms sleep.
      - Expose `unblock()` on `holdNextRead`'s return object to resolve `resumeGate` and allow any held follow-up poll or `readSettingsAfterWrite()` retry (as in `:2054`) to complete cleanly; call `await read.unblock()` after the single-read rollback assertions in all four `holdNextRead` callers (`:2024`, `:2040`, `:2054`, `:2188`).
      - Keep the single-read non-retried rollback assertions at `:2036`, `:2050`, `:2063-:2064`, `:2202` intact.
- **Non-goals:**
  - Do not remove `app-settings.spec.js` from `viewer/test/firefox-specs.js`.
  - Do not weaken any functional assertions or add production changes to `viewer/pages/settings.js` unless a real production bug is demonstrated.
- **Validation:**
  - `npm --prefix viewer run test:browser -- test/app-settings.spec.js`
  - `npm --prefix viewer run test:browser -- test/app-settings.spec.js -g "Custom picked again|with every provider on|a refresh read that lands after a save|a late reserved-provider read|a late model re-read|a late legacy notice re-read" --repeat-each=3 --workers=4`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| In `viewer/test/app-settings.spec.js:2024`, writing the outside `prefs` change before installing `holdNextRead` leaves a sub-second window where a 10 s scheduled poll could consume the new revision before `tick(page)`. | Rare path per `protocol/app/realism.md` (requires the 10 s poll timer to fire inside a sub-second gap right after initial load). | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | Verify the fixed `viewer/test/app-settings.spec.js` cases (`:561` slow upload, `:1730` five-tab phone, and `:2024/:2040/:2054/:2188` live-refresh rollback) pass under full parallel load (`test-support/full-run.sh` in Chromium and Firefox); if the five-tab or live-refresh flake still recurs under full load, capture the failing trace and investigate the underlying latency/render cause. | review-round-1 |

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | D3 / Spec 3 adds `path.dirname(process.execPath)` to PATH, exposing real `claude`/`codex` from nvm's folder and dropping `/usr/local/bin`. | upheld | Superseded D3 with D8: use fixture-local `node` shim in `$bin` and keep `${bin}:/usr/local/bin:/usr/bin:/bin`. |
| intent | minor | D7 states browser causes as established despite MAP marking them hypotheses, and Spec 7 lacks a full-run load check. | upheld | Updated D7 wording and added `Check Once Built` C1 for full-run Chromium/Firefox load verification. |
| intent | minor | Five-tab phone fix (`:1730`) mainly extends deadlines without proving root cause. | upheld | Recorded under `Check Once Built` C1 to verify under full-run load and inspect traces if it recurs. |
| mechanics | blocking | Item 3 still fails on Node 20 because Pi requires Node `>= 22.19.0`; pin with a fixture-local `node` shim. | upheld | Updated Spec 3 and logged D8 to write a fixture-local `node` shim printing `22.19.0`. |
| mechanics | blocking | `sudo-helper/test/install-test.sh:75` guard-refusal check invokes `$repo/sudo-helper/install.sh` and fails in a canonical checkout. | upheld | Updated Spec 1 and logged D9 to run the guard-refusal check against a fixture placed under `$tmp/home/.local/state/wheelchair/worktrees/fixture` with `HOME="$tmp/home"`. |
| mechanics | major | Item 5 makes the no-track test (`app-slug.test.js:78`) pass even if `findSlug` ignores `thread.default_branch` and hardcodes `main`. | upheld | Updated Spec 5 and logged D10 to parameterize `repoWithOldPlans(defaultBranch = 'main')` and pass `'trunk'` in the no-track test. |
| mechanics | major | Item 7 rollback tests rely on `delivered` + 400 ms sleep without waiting for browser processing or blocking a later poll from repairing a rollback. | upheld | Updated Spec 7 and logged D11: block subsequent settings/revision polls after `release()` starts, await held response `.finished()` + two animation frames, and drop the 400 ms sleep. |
| mechanics | minor | Rare path: first rollback test writes outside `prefs` before `holdNextRead`, leaving a gap for a scheduled poll. | accepted-risk | Recorded in Accepted Risks as rare path (`review-round-1`). |
| mechanics | minor | Repeated browser validation command omits `a refresh read that lands after a save`. | upheld | Added `a refresh read that lands after a save` to Spec 7's repeated `-g` validation command. |
| mechanics | minor | Spec 7 slow-upload test should explicitly arm the three response waiters before `release()`. | upheld | Updated Spec 7 to arm all three `PUT` response waiters before `release()`, then await them after `release()`. |

### Round 2 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Spec 1 & D9: added canonical-clone-safe worktree fixture for `sudo-helper/test/install-test.sh` guard-refusal check.
- Spec 3 & D8: replaced `path.dirname(process.execPath)` PATH addition with fixture-local `node` shim returning `22.19.0` while preserving `${bin}:/usr/local/bin:/usr/bin:/bin`.
- Spec 5 & D10: parameterized `repoWithOldPlans(defaultBranch = 'main')` and passed `'trunk'` in the no-track worktree test (`app-slug.test.js:78`).
- Spec 7 & D11: armed slow-upload `PUT` response waiters before `release()`; updated `holdNextRead.release()` to block subsequent settings/revision polls, await held response `.finished()` + two animation frames, and drop the 400 ms sleep; added `a refresh read that lands after a save` to the repeated `-g` command.
- Added `Check Once Built` C1 and Accepted Risks entry for the `:2024` rare path.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Spec 7's two animation frames and slow-upload response waiter have no causal dependency on page-side `res.json()` and microtask handlers, allowing tests to pass before a rollback occurs. | upheld | Updated Spec 7 & logged D13: use a test-only `window.fetch` wrapper awaiting page-side `res.json()` + microtask completion for both `:561` (3rd `PUT`) and `holdNextRead.release()`. |
| mechanics | blocking | Spec 3's retained PATH (`${bin}:/usr/local/bin:/usr/bin:/bin`) still exposes a user-installed `/usr/local/bin/kimi`, which can break the negative Kimi lookup at line 38. | upheld | Updated Spec 3 & logged D12: restrict fixture PATH to `${bin}:/usr/bin:/bin` (dropping `/usr/local/bin`). |
| mechanics | minor | Spec 7's URL-wide hold catches the model save's own `readSettingsAfterWrite()` retry GET and leaves it pending through teardown. | upheld | Updated Spec 7 & logged D13: expose `unblock()` on `holdNextRead` and call it after the single-read rollback assertions so any retry GET finishes cleanly before teardown. |
| mechanics | minor | Legacy-notice rollback test (`:2188`) is a fourth caller of `holdNextRead()` and should be included in the repeated command and C1. | upheld | Added `a late legacy notice re-read` to Spec 7's repeated `-g` command, `unblock()` callers, and `Check Once Built` C1. |

### Round 3 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Spec 3 & D12: restricted fixture PATH in `machine/test/harness-install.test.js:22` to `${bin}:/usr/bin:/bin` (dropping `/usr/local/bin`) to isolate the negative `kimi` lookup at line 38.
- Spec 7 & D13: replaced animation-frame / network-only waits with a test-only `window.fetch` wrapper awaiting page-side `res.json()` + microtask completion for `:561` (3rd `PUT`) and `holdNextRead.release()`; added `unblock()` on `holdNextRead` called after the single-read rollback assertions in all four callers (`:2024`, `:2040`, `:2054`, `:2188`); included `:2188` (`a late legacy notice re-read`) in the repeated browser command and `Check Once Built` C1.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Page-side JSON tracker microtask can fire before `request()`'s `.catch()` and nested async wrappers finish processing the response; needs a subsequent browser task (`setTimeout(0)`) after `res.json()` settles while follow-up reads stay gated. | upheld | Pending user split decision on Spec 7 (`app-settings.spec.js`). |
| mechanics | blocking | Bare `GET /api/settings` completion count is incremented by test calls to `settings(page)` between `held()` and `release()`; needs a unique response marker to identify the held response. | upheld | Pending user split decision on Spec 7 (`app-settings.spec.js`). |
| mechanics | blocking | Closing the follow-up gate only at `release()` lets a 5 s poll started while the stale response is held repair a rollback; gate must close on capture while allowing explicit `settings(page)` probes to bypass it. | upheld | Pending user split decision on Spec 7 (`app-settings.spec.js`). |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-29: Created PLAN.md from MAP.md and confirmed IDEA.md; all seven fixes had direct root-cause defaults (D1–D7), Open Questions and Watch List are empty, `session leads` showed no overlapping active threads. Set `status: ready-for-review` for Round 1 silent review.
- 2026-11-29: Triaged Round 1 (9 counted findings: 2 blocking, 2 major, 5 minor; 1 rare-path accepted-risk). Updated Spec items 1, 3, 5, 7, logged D8–D11, added Check Once Built C1 and Accepted Risks entry; starting Round 2.
- 2026-11-29: Triaged Round 2 (4 counted findings: 2 blocking, 2 minor; intent lens clean). Updated Spec items 3 and 7, logged D12–D13, updated Check Once Built C1; starting Round 3.

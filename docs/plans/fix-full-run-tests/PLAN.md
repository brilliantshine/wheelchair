---
slug: fix-full-run-tests
status: verifying
created: 2026-11-29
---

# Fix failing and flaky unit and server tests blocking full runs

**Idea:** `IDEA.md` — fix the deterministic test failures already broken on `main` and the flaky graph write-lock test under parallel load across `sudo-helper`, `machine`, and `viewer` Node/server suites.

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
| D7 | Fix synchronization races in `viewer/test/app-settings.spec.js`. *(Superseded by D14 — split into follow-up thread.)* | Browser settings tests moved to their own thread after Round 3. | defaulted |
| D8 | Supersedes D3: add a fixture-local `node` shim in `$bin` returning `22.19.0` (matching `harness-install.test.js:79-84`). *(Refined by D12.)* | Putting `path.dirname(process.execPath)` on `PATH` would expose nvm's real `claude`/`codex` binaries and would still fail on Node 20 because Pi requires Node `>= 22.19.0`. | review-round-1 |
| D9 | In `sudo-helper/test/install-test.sh`, run the guard-refusal check against a fixture explicitly under a temp worktree path (`$tmp/home/.local/state/wheelchair/worktrees/fixture` with `HOME="$tmp/home"`) instead of `$repo/sudo-helper/install.sh`. | Running the refusal check against `$repo` fails in a canonical clone because `guard_canonical_clone` allows canonical checkouts. | review-round-1 |
| D10 | Parameterize `repoWithOldPlans(defaultBranch = 'main')` in `viewer/test/app-slug.test.js` and pass a non-`main` branch (`'trunk'`) in the no-track worktree test (`:78`). | Keeps the non-`main` `thread.default_branch` code path genuinely tested instead of letting it pass if `findSlug` hardcoded `main`. | review-round-1 |
| D11 | `holdNextRead.release()` blocking and slow-upload waiters in `viewer/test/app-settings.spec.js`. *(Superseded by D14 — split into follow-up thread.)* | Browser settings tests moved to their own thread after Round 3. | review-round-1 |
| D12 | In `machine/test/harness-install.test.js:22`, set the fixture `PATH` to `${bin}:/usr/bin:/bin` (dropping `/usr/local/bin`) so a user-installed `/usr/local/bin/kimi` cannot break the negative Kimi lookup at line 38. | Standard POSIX utilities (`sh`, `sleep`, `chmod`, `true`) live in `/usr/bin:/bin`; dropping `/usr/local/bin` isolates the negative `kimi` lookup without affecting any shimmed tool. | review-round-2 |
| D13 | Test-only `window.fetch` wrapper and `unblock()` in `viewer/test/app-settings.spec.js`. *(Superseded by D14 — split into follow-up thread.)* | Browser settings tests moved to their own thread after Round 3. | review-round-2 |
| D14 | Split `viewer/test/app-settings.spec.js` (Spec 7) out of this plan into its own follow-up thread ("Fix flaky browser settings tests") and move it to `IDEA.md` Not doing. | Spec items 1–6 have settled cleanly while `app-settings.spec.js` drew blocking review findings in three consecutive rounds; user chose "Split it off". | idea-change |

## Spec

```mermaid
flowchart LR
  S1["1. sudo-helper: umask 022 + worktree guard fixture"] --> V1["bash sudo-helper/test/install-test.sh"]
  S2["2. machine/aside-turns: in-place process.env restore"] --> V2["node --test machine/test/..."]
  S3["3. machine/harness-install: local node shim + /usr/bin:/bin PATH"] --> V2
  S4["4. machine/kimi: fake kimi executable"] --> V2
  S5["5. viewer/app-slug: explicit main + trunk branch"] --> V3["node --test viewer/test/..."]
  S6["6. viewer/server: reapply 409 loser on retry"] --> V3
  V1 --> FR["Full pre-push run"]
  V2 --> FR
  V3 --> FR
```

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
| mechanics | blocking | Page-side JSON tracker microtask can fire before `request()`'s `.catch()` and nested async wrappers finish processing the response; needs a subsequent browser task (`setTimeout(0)`) after `res.json()` settles while follow-up reads stay gated. | upheld | Removed Spec 7 per user split decision D14; moved to follow-up stub ("Fix flaky browser settings tests"). |
| mechanics | blocking | Bare `GET /api/settings` completion count is incremented by test calls to `settings(page)` between `held()` and `release()`; needs a unique response marker to identify the held response. | upheld | Removed Spec 7 per user split decision D14; moved to follow-up stub ("Fix flaky browser settings tests"). |
| mechanics | blocking | Closing the follow-up gate only at `release()` lets a 5 s poll started while the stale response is held repair a rollback; gate must close on capture while allowing explicit `settings(page)` probes to bypass it. | upheld | Removed Spec 7 per user split decision D14; moved to follow-up stub ("Fix flaky browser settings tests"). |

### Round 4 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Removed Spec 7 (`viewer/test/app-settings.spec.js`), its Accepted Risk, and Check Once Built C1; moved browser settings test flakes to follow-up stub ("Fix flaky browser settings tests") and updated `IDEA.md` Not doing per D14 (`idea-change`).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `IDEA.md:33` ("All covered suites pass cleanly during `test-support/full-run.sh`") could be read as including `npm --prefix viewer run test:browser` whose flakes were split out. | upheld | Clarified `IDEA.md:33` to name the `sudo-helper`, `machine`, and `viewer` Node/server suites listed above. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Fix `sudo-helper/install.sh` umask/dir permissions and `sudo-helper/test/install-test.sh` umask 0002 + worktree guard fixture (Spec 1) | `sudo-helper/install.sh`, `sudo-helper/test/install-test.sh` | standard / gpt-6.1-terra | `wc-c6db73dcfdf9-worker` | `bash sudo-helper/test/install-test.sh`, `(umask 0002 && bash sudo-helper/test/install-test.sh)` | done |
| T2 | Fix `aside-turns.test.js` env restore, `harness-install.test.js` local node shim + PATH, and `kimi.test.js` fake kimi binary (Spec 2, 3, 4) | `machine/test/aside-turns.test.js`, `machine/test/harness-install.test.js`, `machine/test/kimi.test.js` | standard / gpt-6.1-terra | `wc-c6db73dcfdf9-worker-2` | `node --test machine/test/aside-turns.test.js`, `node --test machine/test/harness-install.test.js`, `node --test machine/test/kimi.test.js` | done |
| T3 | Parameterize `repoWithOldPlans` in `app-slug.test.js` and reapply 409 loser in `server.test.js` (Spec 5, 6) | `viewer/test/app-slug.test.js`, `viewer/test/server.test.js` | standard / gpt-6.1-terra | `wc-c6db73dcfdf9-worker-3` | `node --test viewer/test/app-slug.test.js`, `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=init.defaultBranch GIT_CONFIG_VALUE_0=master node --test viewer/test/app-slug.test.js`, `node --test viewer/test/server.test.js` | done |

## Log

- 2026-11-29: Created PLAN.md from MAP.md and confirmed IDEA.md; all seven fixes had direct root-cause defaults (D1–D7), Open Questions and Watch List are empty, `session leads` showed no overlapping active threads. Set `status: ready-for-review` for Round 1 silent review.
- 2026-11-29: Triaged Round 1 (9 counted findings: 2 blocking, 2 major, 5 minor; 1 rare-path accepted-risk). Updated Spec items 1, 3, 5, 7, logged D8–D11, added Check Once Built C1 and Accepted Risks entry; starting Round 2.
- 2026-11-29: Triaged Round 2 (4 counted findings: 2 blocking, 2 minor; intent lens clean). Updated Spec items 3 and 7, logged D12–D13, updated Check Once Built C1; starting Round 3.
- 2026-11-29: Triaged Round 3 (3 blocking findings, all on Spec 7; Spec items 1–6 clean). User chose "Split it off" — removed Spec 7, updated IDEA.md Not doing, logged D14 (`idea-change`), posted follow-up stub, and started Round 4 on the reduced Spec.
- 2026-11-29: Round 4 clean (1 minor intent finding on `IDEA.md:33` wording, fixed; 0 mechanics findings). Added Spec Mermaid diagram, set `status: approved`, ran Ready check, and posted approval card.
- 2026-11-29 — T1 accepted (band: scout): merged `wc-c6db73dcfdf9-w1` (`4541306c`); `sudo-helper/install.sh` umask 022 + explicit `$dir` and `sudo-helper/test/install-test.sh` umask 0002 + worktree guard fixture verified.
- 2026-11-29 — T3 accepted (band: scout): merged `wc-c6db73dcfdf9-w3` (`ee9ffe5d`); `viewer/test/app-slug.test.js` branch parameterization and `viewer/test/server.test.js` 409-loser retry verified.
- 2026-11-29 — Choice: T2, `machine/test/aside-turns.test.js`: registered `t.after` as well as retaining restoration in `finally` to cover failures during setup before the existing `try` blocks.
- 2026-11-29 — Choice: T2, `machine/test/kimi.test.js`: used `t.after` to restore `PATH` after the test.
- 2026-11-29 — T2 accepted (band: scout): merged `wc-c6db73dcfdf9-w2` (`bf95a175`); `machine/test/aside-turns.test.js`, `machine/test/harness-install.test.js`, and `machine/test/kimi.test.js` verified.

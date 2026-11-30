---
slug: auto-update
date: 2026-11-30
implemented-by: standard (gpt / gpt-6.1-terra for T1, T2; claude / claude-sonnet-5-5 for T3)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5)
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5; claude / claude-haiku-5-5)
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5; claude / claude-haiku-5-5)
  - round: 3
    lane: claude / claude-opus-5-5
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5; claude / claude-haiku-5-5)
  - round: 3
    lane: gpt / gpt-6.2-sol
    checks: standard (gpt / gpt-6.1-terra; claude / claude-sonnet-5-5; claude / claude-haiku-5-5)
---

# Completion Report — Auto-update setting

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1 `auto_update` defaults (`{ enabled: false, channel: 'release' }`), normalize, describe | this run | `viewer/app/settings.js:67,332,595` | `node --test viewer/test/app-settings.test.js` |
| §1 `PUT /wheelchair/api/settings/preferences` validation, clearing `pending_auto_update`/`deferred_reason` on `enabled: false`, bumping `updates` revision | this run | `viewer/app/routes.js:565-569,657-658,665` | `node --test viewer/test/app-settings.test.js` |
| §2 Eager `ensureApp()` in `--service` mode | this run | `viewer/server.js:2180-2194,2215,2254` | `node --test viewer/test/app-auto-update.test.js` |
| §2 Machine client `passThrough` contract (10s / 60s / 15s) | this run | `viewer/app/auto-update.js:27-29,36` | `node --test viewer/test/app-auto-update.test.js` |
| §2 `updates` revision domain & timestamp-advance bump | this run | `viewer/app/hub.js:23`; `viewer/app/auto-update.js:39-41` | `node --test viewer/test/app-settings.test.js`; `node --test viewer/test/app-auto-update.test.js` |
| §2 `activeTurns(hub)` (live non-waiting sessions, `!ready`/`starting`, `!turn_ended`, `!isHeld(s)` queue, open steps/turns, active/pending non-failed asides, ignores archived) | this run | `viewer/app/auto-update.js:5-19` | `node --test viewer/test/app-auto-update.test.js` |
| §2 `GET /wheelchair/api/settings/updates` (unreachable handling, dual boot-commit restart verification, channel-mismatch hiding preserving `updating` and `error_phase: 'run'`) | this run | `viewer/app/auto-update.js:31-64`; `viewer/app/routes.js:554` | `node --test viewer/test/app-auto-update.test.js` |
| §2 `POST /wheelchair/api/settings/updates/check` & `/run` (check-then-gate, post-fetch `channel_changed` 409, `active_turns` 409, `{ force }`, 409 refusal relays, 202) | this run | `viewer/app/auto-update.js:66-93`; `viewer/app/routes.js:555-558` | `node --test viewer/test/app-auto-update.test.js` |
| §2 Periodic scheduler (`updateCheckInterval`, `updateTimer.unref()`, `Hub.close()`, `periodicTick` skipping disabled/non-serving/`last_attempted_sha`, `waitTimer` -> `flushPending`) | this run | `viewer/app/hub.js:25,116-117,121,131,135`; `viewer/app/auto-update.js:94-110` | `node --test viewer/test/app-auto-update.test.js` |
| §3 Machine hub auth, `this.root = options.root || ROOT`, `isServing()`, `updateOpInFlight` mutex, atomic state file, `last_failed_sha`/`last_failed_error`/`last_attempted_sha`, stale-lock recovery | this run | `machine/service.js:287-288,328,2268-2288,2348-2364` | `node --test machine/test/update.test.js` |
| §3 Canonical clone guard & shared ancestry helpers (`isAncestor`, `atOrBehind`, `localMainSha`) | this run | `machine/service.js:2285-2288`; `machine/update-runner.js:19-36` | `node --test machine/test/update.test.js` |
| §3 `POST /v1/update/check` (`main` & `release` via `gh release view` only, `--no-tags` fetch, fetch error check, 3-way + `refs/heads/main` `atOrBehind`, `current_label`, preserved failure reason) | this run | `machine/service.js:2289-2332` | `node --test machine/test/update.test.js` |
| §3 `POST /v1/update/apply` (no network I/O, `not_serving`/`wrong_branch`/`dirty_tree`/`unpushed_commits`/`ahead_of_target` 409s, detached spawn, atomic `updating` write) | this run | `machine/service.js:2333-2347`; `machine/update-runner.js:37-47` | `node --test machine/test/update.test.js` |
| §3 Detached runner `machine/update-runner.js` (token-scrubbed `auto-update.log`, safety re-checks, checkout, `install.sh` / `WHEELCHAIR_UPDATE_INSTALL_CMD`, no rollback on error, atomic terminal states) | this run | `machine/update-runner.js:1-84` | `node --test machine/test/update.test.js` |
| §4 9th Settings category `updates`, `pollRevision` wiring, 5s open-tab refresh, category open / visibility regain | this run | `viewer/pages/settings.js:19,139,142,198,225-227,2217,3472-3481` | `npm --prefix viewer run test:browser -- app-updates.spec.js app-settings.spec.js` |
| §4 Updates UI (switch, segmented channel radiogroup, `serving === false` alert, status dot/headline/subtitle/note/`pending_auto_update`, preserved error + conditional no-retry line, `409 active_turns` banner, Update now / Check now buttons, mockup-matched `.alert`/`.status`/`.up-switch` CSS) | this run | `viewer/pages/settings.js:3361-3640`; `viewer/pages/settings.css:646-680` | `npm --prefix viewer run test:browser -- app-updates.spec.js` |
| §4 Restart reconnect polling (3s interval, 10s `AbortController`, 90s deadline on disconnect/`machine_unreachable` reset on healthy `updating`, boot-id reload only on reachable terminal state, 90s timeout recovery + Reload page button) | this run | `viewer/pages/settings.js:3421-3470,3543,3570,3614-3624` | `npm --prefix viewer run test:browser -- app-updates.spec.js` |
| §5 Documentation & routers (`viewer/AGENTS.md`, `viewer/app/API.md`, `machine/AGENTS.md`, `machine/API.md`) | this run | `viewer/AGENTS.md:26`; `viewer/app/API.md:248-250`; `machine/AGENTS.md:10-11`; `machine/API.md:37` | Verified directly in source; `node --test machine/test/name-guard.test.js` |

## Deviations from plan

None.

## Routers

- `viewer/AGENTS.md`: added `app/auto-update.js` row to the file/role table (`viewer/AGENTS.md:26`).
- `machine/AGENTS.md`: added `update-runner.js` and `test/update.test.js` rows to the file/role table (`machine/AGENTS.md:10-11`).

## Validation evidence

### `node --test viewer/test/app-settings.test.js`

```text
exit 0
✔ auto-update preferences default, normalize and validate (96.818746ms)
ℹ tests 31
ℹ pass 31
ℹ fail 0
ℹ duration_ms 19325.339599
```

### `node --test viewer/test/app-auto-update.test.js`

```text
exit 0
✔ active turns include live work and asides but exclude waiting and held queues (1.405992ms)
✔ status verifies both running versions and hides stale channel checks (3.325231ms)
✔ run checks before gating and force applies; periodic defers then follows through (1.360565ms)
✔ run relays refusals, rejects channel changes and skips unavailable targets (1.345807ms)
✔ periodic checks skip disabled, non-serving, attempted and changed preferences (0.56669ms)
✔ settings update routes validate force and relay machine refusals (41.580048ms)
✔ service boot starts update scheduler without an HTTP request (119.200277ms)
ℹ tests 7
ℹ pass 7
ℹ fail 0
ℹ duration_ms 220.888887
```

### `node --test machine/test/update.test.js`

```text
exit 0
✔ update routes, checks, guards, stale recovery and detached runner (835.535763ms)
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ duration_ms 911.514683
```

### `node --test machine/test/name-guard.test.js`

```text
exit 0
✔ detector recognizes name checks across lines (5.735107ms)
✔ tool names do not dispatch outside connectors (222.56476ms)
ℹ tests 2
ℹ pass 2
ℹ fail 0
ℹ duration_ms 280.974217
```

### `npm --prefix viewer run test:browser -- app-updates.spec.js app-settings.spec.js`

```text
exit 0
Running 232 tests using 2 workers
  ✓ 12/12 [chromium] app-updates.spec.js
  ✓ 218/218 [chromium + firefox] app-settings.spec.js (2 capture-only tests skipped)
  2 skipped
  230 passed (4.8m)
```

## Known gaps / residual risks

- See `PLAN.md` Accepted Risks (brief `install.sh` execution window after idle check; rare sub-second race where runner exits before parent writes `updating` PID).
- Full repo test run (`bash test-support/full-run.sh <log-dir>`) will run after verifiers pass, per root `AGENTS.md` (`Test picker and full run`).

## Remediation rounds

### Remediation 1 (after Verification Attempt 1 at `ada1daaa`)

- **Attempt 1 verdict:** Claude (`claude-opus-5-5`) PASS; GPT (`gpt-6.2-sol`) FAIL (4 GAPs).
- **R1-1 (`viewer/pages/settings.js`, `viewer/test/app-updates.spec.js`, Claude standard):**
  - Removed the `action === 'run' && result.machine_unreachable` override in `updateAction()` so clicking **Update now** while the hub machine is unreachable immediately shows the error alert and keeps buttons enabled instead of entering `"Restarting wheelchair…"` for 90s.
  - Appended ` · Update available: <target>` to `updateSubtitle()` when `state === 'error' && update_available && target` so a failed update keeps the available target version visible. (The inline mid-turn `.alert` warning banner with **Update anyway** and **Cancel** is intentionally retained because Spec §4 `PLAN.md:283` explicitly specifies it over the static desktop mockup.)
  - Added Playwright coverage for both fixes (`13` tests per browser).
- **R1-2 (`viewer/pages/settings.css`, Claude light):**
  - Changed `[data-block="updates"] .seg-radio button` from `flex: 1 1 auto` to `flex: 1 1 0` (50/50 split matching `mockup-updates-mobile.html`) and added `.panel [data-block="updates"] .status button.primary { min-height: 34px; padding: 6px 14px; }`.
- **R1-3 (`viewer/test/firefox-specs.js`, Claude light):**
  - Added `'app-updates.spec.js'` to `viewer/test/firefox-specs.js` per `CONTRIBUTING.md:95`.
- **Post-remediation validation:** `npm --prefix viewer run test:browser -- app-updates.spec.js` (`26 passed` across Chromium and Firefox, `exit 0`); `node --test machine/test/name-guard.test.js` (`2 passed`, `exit 0`).

### Remediation 2 (after Full-run failure at `cf1156fb`)

- **Attempt 2 verdict:** Claude (`claude-opus-5-5`) PASS; GPT (`gpt-6.2-sol`) 2 rare-path GAPs recorded in `PLAN.md` Accepted Risks (`verification-2`) -> PASS.
- **Full-run failure at `cf1156fb`:** 7/8 suites passed (`viewer-node`, `machine`, `test-support`, `sensitivity`, `codex`, `install`, `sudo-helper`); `viewer-browser` passed 2047/2049 tests and failed only `viewer/test/background-settings-surfaces.spec.js` (Chromium + Firefox phone) because `OWNERS` listed 8 categories while `.cat-link` had 9.
- **R2-1 (`viewer/test/background-settings-surfaces.spec.js`, Claude standard):** Added `updates` to `OWNERS` and `NESTED` with an async wait for `.status-sub`. No CSS changes were needed; `updates` passed all solid-panel, gutter, and sideways-scroll assertions over a custom background image.
- **Post-remediation validation:** `npm --prefix viewer run test:browser -- background-settings-surfaces.spec.js` (`8 passed`, Chromium + Firefox, `exit 0`); `npm --prefix viewer run test:browser -- app-updates.spec.js` (`26 passed`, `exit 0`); `node --test machine/test/name-guard.test.js` (`2 passed`, `exit 0`).

### Verification Attempt 3 & Full Run (`c3e6de18`)

- **Attempt 3 verdict:** Claude (`claude-opus-5-5`) PASS; GPT (`gpt-6.2-sol`) PASS (0 GAPs).
- **Full repo test run (`bash test-support/full-run.sh`):**

```text
commit c3e6de18a3d1527cf1dd4206e230d077b1e0d45e
suite viewer-browser exit 0 seconds 628
suite viewer-node exit 0 seconds 144
suite machine exit 0 seconds 177
suite test-support exit 0 seconds 41
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 28
suite install exit 0 seconds 61
suite sudo-helper exit 0 seconds 10
```

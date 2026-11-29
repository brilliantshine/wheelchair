---
slug: fix-full-run-tests
status: confirmed
mode: thorough
created: 2026-11-29
---

# Fix failing and flaky tests blocking full runs

## What we're building

Targeted fixes for the deterministic test failures already broken on `main` and the flaky tests that time out or lose writes under parallel load during full test runs. This covers the `sudo-helper`, `machine`, and `viewer` suites (both server/unit tests and browser tests).

## Why — the problem

Full pre-push test runs (`test-support/full-run.sh`) currently fail on unrelated tests that are already broken on `main` or flake when suites run in parallel:

- **Deterministic failures on `main`**:
  - `sudo-helper/test/install-test.sh` (exits 1)
  - `machine/test/aside-turns.test.js` (Pi aside turn flow fails with `'failed'` instead of `'ok'`)
  - `machine/test/harness-install.test.js` (detached install route persistence assertion `1 !== 22`)
  - `machine/test/kimi.test.js` (login test fails with status 409 because Kimi Code is not installed)
  - `viewer/test/app-slug.test.js` (plan directory detection returns empty list instead of `['new-thing']`)
- **Flaky under parallel load**:
  - `viewer/test/server.test.js` (global write lock retry loses one concurrent write under load)
  - `viewer/test/app-settings.spec.js` (slow upload poll timeout in Chromium; tab count and live-refresh/Models timeouts in Firefox)

Every thread doing a full verification run has to diagnose, re-run, and confirm these as baseline failures before it can push, slowing down delivery and masking real regressions.

## What good looks like

- Every listed deterministic test passes reliably on a clean checkout of this branch (or is confirmed already fixed on `main` if a recent merge resolved it).
- Every listed flaky test passes reliably under parallel load during `test-support/full-run.sh`, in both Chromium and Firefox where applicable, without needing isolated retries.
- A full run of `test-support/full-run.sh` completes cleanly with exit 0 across all suites and no baseline failure exemptions needed for these tests.

## Not doing

- Rewriting or redesigning unrelated features or test suites outside the listed failures and flakes.
- Weakening assertions, deleting tests, or skipping coverage just to make a test green.
- Changing production behavior beyond fixing real bugs exposed by these failing or flaky tests.

## Constraints

- Fixes must follow `CONTRIBUTING.md` (isolated viewer servers with `--port` and `--cache-root`, unquoted Node test globs, no edits outside the repo or to live user services).
- Browser tests must keep running in Chromium and (for specs listed in `viewer/test/firefox-specs.js`) Firefox.
- Any real production bug uncovered by a failing or flaky test (such as a lock/retry race) must be fixed at the root cause rather than papered over with arbitrary sleeps.

---
slug: fix-full-run-tests
status: confirmed
mode: thorough
created: 2026-11-29
---

# Fix failing and flaky unit and server tests blocking full runs

## What we're building

Targeted fixes for the deterministic test failures already broken on `main` and the flaky graph write-lock test under parallel load during full test runs. This covers the `sudo-helper`, `machine`, and `viewer` Node/server suites.

## Why — the problem

Full pre-push test runs (`test-support/full-run.sh`) currently fail on unrelated unit and server tests that are already broken on `main` or flake when suites run in parallel:

- **Deterministic failures on `main`**:
  - `sudo-helper/test/install-test.sh` (exits 1)
  - `machine/test/aside-turns.test.js` (Pi aside turn flow fails with `'failed'` instead of `'ok'`)
  - `machine/test/harness-install.test.js` (detached install route persistence assertion `1 !== 22`)
  - `machine/test/kimi.test.js` (login test fails with status 409 because Kimi Code is not installed)
  - `viewer/test/app-slug.test.js` (plan directory detection returns empty list instead of `['new-thing']`)
- **Flaky under parallel load**:
  - `viewer/test/server.test.js` (global write lock retry loses one concurrent write under load)

Every thread doing a full verification run has to diagnose, re-run, and confirm these as baseline failures before it can push, slowing down delivery and masking real regressions.

## What good looks like

- Every listed deterministic test passes reliably on a clean checkout of this branch (in both linked worktrees and the canonical clone, regardless of host umask, Node version, or git `init.defaultBranch`).
- The `viewer/test/server.test.js` global write lock concurrency test passes reliably regardless of which concurrent write wins the race.
- The `sudo-helper`, `machine`, and `viewer` Node/server suites listed above report no failures for these tests during `test-support/full-run.sh`, with no baseline failure exemptions needed.

## Not doing

- Browser settings test flakes in `viewer/test/app-settings.spec.js` (`:561` slow upload, `:1730` five-tab phone, `:2024/:2040/:2054/:2188` live-refresh rollback) — split into their own follow-up thread ("Fix flaky browser settings tests").
- Rewriting or redesigning unrelated features or test suites outside the listed failures and flake.
- Weakening assertions, deleting tests, or skipping coverage just to make a test green.
- Changing production behavior beyond fixing real bugs exposed by these failing tests.

## Constraints

- Fixes must follow `CONTRIBUTING.md` (isolated viewer servers with `--port` and `--cache-root`, unquoted Node test globs, no edits outside the repo or to live user services).
- Any real production bug uncovered by a failing test (such as the `sudo-helper/install.sh` directory umask defect) must be fixed at the root cause rather than papered over.

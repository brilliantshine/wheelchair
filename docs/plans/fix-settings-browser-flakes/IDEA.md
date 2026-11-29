---
slug: fix-settings-browser-flakes
status: confirmed
mode: thorough
created: 2026-11-29
---

# Fix flaky Settings browser tests under parallel load

## What we're building

Stabilize three groups of flaky Settings browser tests in `viewer/test/app-settings.spec.js`: the slow-upload test in Chromium, the five-tab phone layout test in Firefox, and the four live-refresh rollback tests in Firefox. Each test will wait reliably for the real work it checks instead of racing against parallel CPU load.

## Why — the problem

During full test runs, browser workers run alongside the other test suites. Under that parallel load, these six Settings tests intermittently time out or race with background refreshes even on `main`, stalling unrelated threads and requiring manual retries.

## What good looks like

- The slow-upload test in Chromium, the five-tab phone layout test in Firefox, and all four live-refresh rollback tests in Firefox pass reliably across repeated runs and under parallel load.
- Each test still checks the same Settings behavior without weakening its assertions or allowing a later background refresh to hide a real rollback bug.
- The browser suite (`npm --prefix viewer run test:browser`) passes cleanly.

## Not doing

- Changing production Settings behavior, unless a genuine production bug is found.
- Weakening assertions, skipping tests, or removing `viewer/test/app-settings.spec.js` from Firefox coverage.
- Touching the unit and server test fixes handled in the parent thread (`fix-full-run-tests`).

## Constraints

- `viewer/test/app-settings.spec.js` must stay on the Firefox spec list (`viewer/test/firefox-specs.js`) and run in both Chromium and Firefox.
- Test synchronization must not weaken the rollback assertions or let later refreshes mask failures.
- All changes must follow `CONTRIBUTING.md`.

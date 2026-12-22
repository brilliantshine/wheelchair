# Router

## Purpose
Shared test infrastructure: supervised runners, temp folders, the test picker and full run, and smoke and Mac CI checks.

## Directories
- smoke/ — hearth-only smoke checks, including a live one that costs model turns
- macos/ — Mac CI end-to-end check with fake `claude` and `tailscale`
- test/ — tests for the runners and shared run folder

## Important Files
- pick-tests.js — prints the test commands covering a change, and the full-run reuse query
- test-map.json — path-to-suite map used by the picker
- full-run.sh — runs every suite and writes `summary.txt`
- supervised-run.js — test command supervisor with timeouts
- supervised-watchdog.js — bounded child runs with timeouts, locks and exit-code mapping for the supervisor
- supervised-registry.js — atomic JSON records of supervised launches and the NODE_OPTIONS preload setup
- run-dir.js — one per-process temp folder for tests, swept when its owner is gone
- viewer-node-run.js — wrapper for the viewer Node tests
- viewer-browser-run.js — wrapper for the viewer Playwright tests
- browser-workers.js — Playwright worker count
- node-concurrency.js — Node test concurrency
- native-planning.js — scripted Codex planning process for fixtures
- machine-hooks-setup.sh — Gemini hooks guard setup for machine tests
- machine-hooks-finalize.sh — Gemini hooks guard finalize for machine tests
- process-ownership.js — process and process-group liveness and ownership checks for test cleanup
- http-teardown.js — closes test HTTP servers
- detached-preload.js — preload that registers detached child processes so the supervisor can reap them
- check-browser-cleanup.js — checks browser launcher processes exit after tests
- browser-active-reporter.js — Playwright reporter of active tests
- under-load.sh — runs a suite under extra CPU load

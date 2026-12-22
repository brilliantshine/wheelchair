# Map: load-sensitive tests

Checked against: `63d567e950d4a333dd1a1dceb07f3e3bb7fc6009` (`origin/main`)
Files covered: `test-support/full-run.sh`, `test-support/browser-workers.js`, `test-support/node-concurrency.js`, `test-support/detached-preload.js`, `test-support/supervised-watchdog.js`, `machine/test/run.sh`, `viewer/playwright.config.js`, `viewer/test/helpers/server.js`, `viewer/test/helpers/app.js`, `viewer/test/helpers/app-planning.js`.

A full run runs each suite in the foreground, one after another, with `viewer-browser` last (`test-support/full-run.sh:136-171`). `browser-workers.js` chooses up to `6` browser workers (`Math.min(6, Math.floor(cpus / 2))` divided by `others + 1`, min `2`, `test-support/browser-workers.js:7-13`), while `node-concurrency.js` chooses up to `6` Node test workers in a full run (`min(6, max(2, floor(cpus/2)))`, `test-support/node-concurrency.js:5-14`). On 12 cores, the Node suites and the final browser suite each use up to 6 workers, at separate times.

```text
full run -> [fg] viewer-node (node_concurrency workers; 103 files spawn viewer/server.js)
         -> [fg] machine (node_concurrency workers; detached spawns gated by detached-preload.js)
         -> [fg] test-support (node_concurrency workers; timing/lock/watchdog fixture tests)
         -> [fg] sensitivity, codex, install, sudo-helper, secret-helper
         -> [fg] viewer-browser (up to 6 workers; each spawns viewer/server.js + browser)
```

- `viewer/test/helpers/server.js:150-185`: `startServer()` spawns `viewer/server.js` as a child process with a 5 s URL startup deadline (`waitForLine`, `:42-86`) and retries recognized port clashes up to 5 attempts only when `port` is omitted (`:160-184`).
- `viewer/test/helpers/app.js:10-44`: `setup()` calls `startMachine()` and `startServer()`, and returns `ctx.reset()` for server reuse when `allowReset: true`. While 59 of 81 browser specs (`*.spec.js`) use `allowReset`, zero real Node test files (`*.test.js`) use it (only `helpers-reset.test.js` and `server-reset.test.js`).
- `test-support/supervised-watchdog.js:207` injects `test-support/detached-preload.js` via `NODE_OPTIONS`, gating every `detached: true` `spawn`/`fork` through a `/bin/sh` poll loop (`GATE_POLL_MS = 20`, `/bin/sleep 0.02`) and anchor process (`test-support/detached-preload.js:11-13,44,76-89`).

Not checked in this pass: `test-support/run-dir.js`, `viewer/test/helpers/app-views-setup.js`, `viewer/test/server.test.js`, `viewer/test/app-settings.spec.js`, `viewer/server.js`, `viewer/pages/settings.js`, individual `test-support/test/*.test.js` timing assertions, and live CPU/I/O profiling under load.

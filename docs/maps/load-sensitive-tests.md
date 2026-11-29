# Map: load-sensitive tests

Checked against: `fca9c01d935a1fc986273730f990c23e46f1d59d` (origin/main). Files covered: `test-support/full-run.sh`, `test-support/browser-workers.js`, `test-support/node-concurrency.js`, `test-support/run-dir.js`, `machine/test/run.sh`, `viewer/playwright.config.js`, `viewer/test/helpers/server.js`, `viewer/test/helpers/app-views-setup.js`, `viewer/test/server.test.js`, `viewer/test/app-settings.spec.js`, `viewer/server.js`, `viewer/pages/settings.js`.

A full run starts Playwright beside the sequential Node and other suites, each reporting its own result (`test-support/full-run.sh:100-143`). Browser workers and Node test concurrency each use independent CPU-based limits up to six (`test-support/browser-workers.js:7-12,48-60`, `test-support/node-concurrency.js:5-11`, `machine/test/run.sh:13-17`, `viewer/playwright.config.js:12-19`).

```text
full run -> browser workers -> browser result
         -> node suites     -> suite results -> summary
```

Servers use isolated state and cache directories; startup has a five-second URL deadline and only retries recognized port collisions (`viewer/test/helpers/server.js:42-59,70-103`). Temporary run directories track owners and children for cleanup, not resource admission (`test-support/run-dir.js:73-107,121-144`). The reported lock test contains an actual outcome-order bug and Settings tests contain asynchronous waits; their detailed paths and limits are in `docs/plans/fix-full-run-tests/MAP.md`.

Not checked: a fresh load reproduction, process CPU utilization, every browser timeout, all child ownership, or role and picker gates. The earlier version covered those gates only indirectly; `docs/maps/full-test-runs.md` has a historical overview and must be rechecked for changed files before reuse.

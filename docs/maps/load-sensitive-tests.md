# Map: load-sensitive tests

Checked against: `5d097be234b7ed2f93ef31c4885a56813f217434` (origin/main)
Files covered: `test-support/full-run.sh`, `test-support/test/full-run.test.js`, `test-support/browser-workers.js`, `viewer/playwright.config.js`, `viewer/test/helpers/server.js`, `viewer/test/helpers/app.js`, `viewer/test/helpers/app-machine.js`, `machine/test/run.sh`, `machine/test/switch-http.test.js`.

## Flow

A full run overlaps browser workers with a sequence of other suites; TERM/HUP signal both process groups and escalate after 45 seconds (`test-support/full-run.sh:34-65,72-110`). The runner fixture tests both signals and demands both children stop, plus no summary (`test-support/test/full-run.test.js:60-71`).

```text
full run -> browser workers -----------------> result
         -> node and other suites -----------> result
         -> TERM/HUP -> signal process groups -> cleanup
```

The browser worker decision is fixed at startup, based on PID files, while machine and viewer Node invocations have no explicit concurrency setting (`test-support/browser-workers.js:48-60`; `machine/test/run.sh:12-13`; `test-support/full-run.sh:104-106`). Each viewer server waits five seconds for startup and retries only recognized port collisions; its stop escalates after 1.5 seconds (`viewer/test/helpers/server.js:42-59,70-111`). App setup adds a fake machine and its own state directory (`viewer/test/helpers/app.js:9-30`). The machine switch fixture uses isolated state and explicit polling (`machine/test/switch-http.test.js:18-40,136-159`).

Not checked: actual failing logs, all per-test deadlines, other process ownership, or a load reproduction.

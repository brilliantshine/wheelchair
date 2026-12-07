# Map: full test runs

Checked against: `43ff7dd6a0daf6193ac13072a083ce24caee880d` (origin/main)
Files covered: `test-support/full-run.sh`, `test-support/browser-workers.js`, `test-support/node-concurrency.js`, `test-support/pick-tests.js`, `test-support/test-map.json`, `test-support/test/full-run.test.js`, `test-support/test/browser-workers.test.js`, `machine/test/run.sh`, `viewer/playwright.config.js`, `protocol/app/lead.md`, `protocol/app/sub-lead.md`, `protocol/app/verifier.md`, `protocol/app/worker.md`, `AGENTS.md`, `CONTRIBUTING.md`.

## Flow

For full verification the starter launches a full run on the checked commit alongside verifiers; a replacement fix stops it and starts another (`protocol/app/sub-lead.md:275-283`, `protocol/app/lead.md:120-124`). The picker compares base and head, infers or maps tests, and emits individual commands or whole suites (`test-support/pick-tests.js:74-129`). Verifiers skip picked whole suites covered by the full run, but run picked individual tests and every Spec command (`protocol/app/verifier.md:44-54`).

```text
checked commit -> verifier -> picker -> individual tests and Spec commands
               -> full run -> lock -> browser + other suites -> summary -> gate
```

The runner refuses tracked changes both before and after admission; with `flock` it queues on a machine-wide default lock and records holder PID and commit, otherwise (including default macOS) it runs without locking (`test-support/full-run.sh:26-29,66-92`). It runs browser tests (registering active full runs under `workersDir()` in `/tmp/wheelchair-browser-tests-<uid>`, `test-support/browser-workers.js:48-80`) alongside sequential viewer-node, machine, test-support, sensitivity, codex, install, sudo-helper and secret-helper suites, records each exit and duration in `summary.txt` with HEAD, and exits nonzero on failure (`test-support/full-run.sh:100-162`). `set -m` puts browser and current suite jobs in their own process groups; `TERM`/`HUP`/`INT` traps stop both process groups without a summary (`test-support/full-run.sh:33-64`), whereas `SIGKILL` bypasses the trap. Runner fixtures cover locking, signals, dirty trees and no-flock operation (`test-support/test/full-run.test.js:40-136`).

The picker reads the map and tests at head, handles renames, imports and basenames, and fans out shared or unmapped files; ordinary docs and Markdown can select nothing, but explicit map entries still apply (`test-support/pick-tests.js:74-122`, `test-support/test-map.json:3-35`). Protocol and several shared directories map to every suite (`test-support/test-map.json:3-13,37-125`). Browser tests run Chromium and a Firefox subset; browser and Node concurrency are separately bounded (`viewer/playwright.config.js:3-18`, `test-support/browser-workers.js:7-12`, `test-support/node-concurrency.js:5-11`, `machine/test/run.sh:13-17`).

Not checked: every picker map entry, actual runtime performance, or unrelated role gates.

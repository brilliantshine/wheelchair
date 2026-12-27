## Cause

The catch at machine/lib/native/lead.js:574 cancels every marked 422 build start, including replacement verifiers. This writes cancelled before machine/service.js comparisonReceipt checks the replacement gate; the catch owns the incorrect cancellation, so the exception belongs there rather than in the receipt.

## Work and tests

| Item | Evidence |
| --- | --- |
| Work 1 | `machine/lib/native/lead.js:574` explains the gate; line 575 excludes replacements, and line 579 rethrows the original error. |
| Work 2 | `machine/service.js:2309` and `machine/service.js:2310` remain unchanged. |
| Test 1 | `machine/test/native-runner.test.js:5600` claims the real retired gate before the simulated launch stops; lines 5604–5610 assert the marked 422 and `retired` receipt. |
| Test 2 | `machine/test/native-runner.test.js:5576` also runs without a retirement claim; lines 5608–5610 assert `starting`, not `cancelled`. On main `ec1e92439`, `git show ec1e92439:machine/lib/native/lead.js` shows the direct `await owners.start` after saving `starting`; `git show ec1e92439:machine/service.js` shows native `comparisonLaunchState` returns `starting` unless the gate is retired or launch started, and `comparisonReceipt` passes that state to `recoveryLaunchReceipt`. |
| Test 3 | `machine/test/native-runner.test.js:5557` through 5573 retains the ordinary confirmed cancellation and unconfirmed stop assertions unchanged. |
| Test 4 | Removed `!session.recovery_replaces` once, ran the three focused cases, then restored it: ordinary passed, both replacements failed. |
| Viewer scratch | `viewer/test/app-planning-remote-single.test.js:430` temporarily expected `/stopped while starting on/`; line 431 checks `retired`. Restored before committing. |

## Validation

Code commit: `4f53bb4fb`; starting commit: `09fad8440b6fc99980815169584b8d8c2da30201`.

- Focused mutation: `node --test --test-name-pattern='a (definite build startup failure|replacement verifier stopped)' machine/test/native-runner.test.js` with guard removed: `ok 1` ordinary; `not ok 2` retired; `not ok 3` starting; `# pass 1`, `# fail 2`. With guard restored: `# pass 3`, `# fail 0`.
- `node --test machine/test/native-runner.test.js machine/test/service.test.js`: `# tests 335`, `# pass 335`, `# fail 0`.
- `npm --prefix viewer test -- test/app-planning-remote-single.test.js` with scratch expectation: `# tests 35`, `# pass 35`, `# fail 0`.
- `node test-support/pick-tests.js --base 09fad8440b6fc99980815169584b8d8c2da30201`: selected viewer-node, viewer-browser and machine commands; ran only the requested machine command, `node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/comparison-exact-entrypoint.test.js machine/test/comparison-fallback.test.js machine/test/comparison-launch.test.js machine/test/comparison-runtime.test.js machine/test/comparison-worker-cleanup.test.js machine/test/comparison-worker-results.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-input-s3.test.js machine/test/lead-input.test.js machine/test/lead-send-now-evidence.test.js machine/test/lead-terminal.test.js machine/test/multi-repo-workspace.test.js machine/test/name-guard.test.js machine/test/native-providers.test.js machine/test/native-runner.test.js machine/test/planning-sub-lead.test.js`: `[cache] machine: 7 passed, 0 failed, 9 cached`.

Initial fixture runs failed with `build starter unavailable` until the simulated parent was given a matching live native owner and transport; the final checks above passed. Nothing requested remains unchecked.

## Decisions

- `machine/test/native-runner.test.js`: parameterized the two replacement cases, used a matching simulated live parent and simulated stopped owner, and claimed the real retirement gate inside `owners.start` after the replacement entered its gate, before launch.

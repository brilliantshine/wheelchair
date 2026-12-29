# Machine service tests and tooling

Checked against `6f25a05755ea52d8dfaad79ad7d024495d552aef`; `test-support/test-map.json`, `test-support/pick-tests.js`, `test-support/test-cache.js`, `eslint.config.js`, `machine/service.js`, `machine/update-runner.js`, `install.sh`, `viewer/app/auto-update.js`.

Every explicit map entry whose glob names `machine/service.js` is additive; each adds the tests below without suppressing fallback (test-support/pick-tests.js:165-174). The additional broad `machine/**` entry adds `machine/test/name-guard.test.js` (test-support/test-map.json:301).

| Map line | Added tests |
|---:|---|
| 25 | viewer/test/app-comparison-verifier-delivery.test.js, viewer/test/app-comparison-launch.test.js, viewer/test/app-planning-remote-single.test.js, viewer/test/app-native-pilot.test.js, viewer/test/app-native-history.test.js, viewer/test/app-native-special.test.js, viewer/test/app-live-restart.test.js, viewer/test/app-lead-succession-init.test.js, viewer/test/app-durable-lead-delivery.test.js, viewer/test/app-send-now.spec.js |
| 30 | machine/test/comparison-exact-entrypoint.test.js, machine/test/comparison-worker-cleanup.test.js, machine/test/comparison-worker-results.test.js, machine/test/comparison-launch.test.js, machine/test/comparison-runtime.test.js, machine/test/comparison-fallback.test.js, machine/test/planning-sub-lead.test.js, machine/test/native-runner.test.js, machine/test/native-providers.test.js |
| 40 | machine/test/runtime-stability.test.js |
| 93 | machine/test/message-start-core.test.js, machine/test/message-start-evidence.test.js, machine/test/message-start.test.js, machine/test/message-start-own-paste.test.js, machine/test/service-own-paste.test.js |
| 93 | machine/test/comparison-exact-entrypoint.test.js, machine/test/comparison-fallback.test.js, machine/test/comparison-launch.test.js, machine/test/comparison-runtime.test.js, machine/test/comparison-worker-cleanup.test.js, machine/test/upload-source-integration.test.js |
| 154 | secret-helper |

The picker also selects matching test basenames and direct relative imports, then all matching map entries. An additive match does not count as coverage; without a non-additive map or filename/import match a new `machine/lib/` file selects the whole machine suite. A matching test can instead suppress the fallback, while additive entries still add their readers (test-support/pick-tests.js:145-185). Moving a function into a new file therefore changes the selected tests; the entries naming the old path do not automatically follow it.

The cache fingerprints observed file, directory and tree paths and runtime configuration; a hit needs a prior passing trace and matching observations (test-support/test-cache.js:3-11, test-support/test-cache.js:315-345). Machine runner and hook scripts enter the machine runtime fingerprint (test-support/test-cache.js:304-307). ESLint applies common Node rules to all JS and has no special rule for `machine/service.js` or `machine/lib/` (eslint.config.js:1-15).

Update availability compares commit SHAs, not a list of changed machine files (machine/service.js:8352-8396). Apply starts a detached updater; it checks out the target and runs `install.sh` (machine/service.js:8397-8411, machine/update-runner.js:77-93). The installer writes a machine entrypoint pointing at `machine/service.js` and restarts both services on systemd (install.sh:466-484); macOS launches `$ROOT/$label/service.js` (install.sh:376-381). The hub checks both boot versions after update (viewer/app/auto-update.js:60-64).

## Not checked

Complete per-group test coverage and all mechanisms for detecting local changes and restarting outside the auto-update/installer path.

# Map: full test runs

Checked against: `5740e2dca` (origin/main)
Files covered: `test-support/full-run.sh`, `test-support/browser-workers.js`, `test-support/node-concurrency.js`, `test-support/pick-tests.js`, `test-support/test-map.json`, `test-support/test/full-run.test.js`, `test-support/test/browser-workers.test.js`, `machine/test/run.sh`, `viewer/playwright.config.js`, `protocol/app/lead.md`, `protocol/app/sub-lead.md`, `protocol/app/verifier.md`, `protocol/app/worker.md`, `AGENTS.md`, `CONTRIBUTING.md`.

## Flow

In full verification the verifiers go first. After they pass, the starter runs the full run on that commit unless it is covered (`protocol/app/sub-lead.md:333-335,353-366`; `protocol/app/lead.md:184-190`). Covered means it passed a full run, or it descends from such a commit and the picker selects nothing in between (`protocol/app/lead.md:204-207`). Verifiers run Spec commands and individually picked test files, and skip suites the picker selects whole (`protocol/app/verifier.md:49-60`). Workers never run the full run (`protocol/app/worker.md:51-53`).

```text
commit -> verifier (Spec commands, picked test files)
       -> pass -> covered? -- yes --> push
                     | no
                 full run -> lock -> browser + other suites -> summary.txt -> push
```

The runner refuses tracked changes before and after admission (`test-support/full-run.sh:26-29,87-90`). With `flock` it queues on a machine-wide lock and records holder PID and commit; without it, it runs unlocked (`test-support/full-run.sh:66-94`). Browser tests run beside the other eight suites, which run one after another, each under `supervised-run.js` (`test-support/full-run.sh:109,123,139-146`). `summary.txt` holds HEAD and each suite's exit and duration (`test-support/full-run.sh:159-163`). `TERM`/`HUP`/`INT` stop both process groups and write no summary (`test-support/full-run.sh:36-64`). Fixtures cover dirty trees, locking, signals and no-flock operation (`test-support/test/full-run.test.js:161-298`).

The picker diffs base and head (both sides of a rename), reads the map at head, selects tests by name, import and map, and fans out shared directories (`test-support/pick-tests.js:76-115`). Unmapped docs and Markdown skip the fallbacks, so they select nothing (`test-support/pick-tests.js:119-123`). Map entries still apply to them: `protocol/**` and several shared directories select every suite (`test-support/test-map.json:14-27,49-146`).

Concurrency is bounded separately for browser and Node (`viewer/playwright.config.js:7-18`, `test-support/browser-workers.js:7-12`, `test-support/node-concurrency.js:5-8`, `machine/test/run.sh:13-27`). Chromium runs every spec, Firefox a subset (`viewer/playwright.config.js:16-18`).

Not checked: every picker map entry, runtime performance, or unrelated role gates.

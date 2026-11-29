# Map: full test runs

Checked against: `5d097be234b7ed2f93ef31c4885a56813f217434` (origin/main)
Files covered: `test-support/full-run.sh`, `test-support/browser-workers.js`, `test-support/pick-tests.js`, `test-support/test-map.json`, `test-support/test/full-run.test.js`, `test-support/test/browser-workers.test.js`, `machine/test/run.sh`, `viewer/playwright.config.js`, `protocol/app/lead.md`, `protocol/app/sub-lead.md`, `protocol/app/verifier.md`, `protocol/app/worker.md`, `AGENTS.md`, `CONTRIBUTING.md`.

## Flow

The picker examines the base-to-head diff and mapped or inferred readers; shared files fan out to whole suites, with fallbacks (`test-support/pick-tests.js:46-124`). A full verification starts the full run on the verification commit, in parallel with verifiers, and waits for its result (`protocol/app/sub-lead.md:275-307`). The runner rejects tracked changes, records HEAD, runs browsers alongside sequential other suites, then writes the fixed-order summary (`test-support/full-run.sh:26-33,67-127`).

```text
commit -> picker -> targeted checks
       -> full run -> browser -----------------> summary -> verification gate
                   -> viewer node -> machine -> other suites -> summary
```

There is no full-run lock in this runner; TERM/HUP signal both process groups, wait up to 45 seconds, then KILL survivors, with no summary (`test-support/full-run.sh:34-65,72-110`). Node commands have no concurrency flag (`test-support/full-run.sh:104-106`; `machine/test/run.sh:12-13`). Browser workers register a PID after counting others; this is neither an atomic admission lock nor a dynamic rebalance. Full runs choose `max(2, floor(min(8, floor(cpus/2))/(others+1)))`; non-full runs choose two, and the environment can retain a full-run decision (`test-support/browser-workers.js:7-12,15-60`). Browser tests cover Chromium and a Firefox subset (`viewer/playwright.config.js:3-19`). Existing runner tests cover summaries, overlapping suites, dirty trees and TERM/HUP, while worker tests cover count and PID operations (`test-support/test/full-run.test.js:38-76`; `test-support/test/browser-workers.test.js:10-40`).

Not checked: every picker map entry, runtime performance, or every role's unrelated gates.

# Map: full test runs

Checked against: `d579b577e77f2a6158473b2805a7238e35c794d6` (origin/main)
Files covered: `test-support/full-run.sh`, `test-support/cached-run.js`, `test-support/test-cache.js`, `test-support/pick-tests.js`, `test-support/test-map.json`, `test-support/test/pick-tests.test.js`, `protocol/app/worker.md`, `protocol/app/verifier.md`, `protocol/app/repo-law.md`, `AGENTS.md`, `CONTRIBUTING.md`.

## Flow

Workers run focused checks, not the full run (`protocol/app/worker.md:28-30,63-65`). Verifiers run the Spec and applicable focused checks (`protocol/app/verifier.md:65-79`). For full verification, each pushed commit needs a completed full run or eligible reuse with the required focused commands (`protocol/app/repo-law.md:110-174`).

```text
commit -> focused checks -> full run or reuse query -> push coverage
                             |
                             -> browser + eight suites -> summary
```

The full runner refuses tracked dirty changes, optionally queues on flock, starts the browser in parallel and runs the other eight suites sequentially under the supervisor. It defaults to the cache, with WHEELCHAIR_NO_CACHE=1 selecting direct commands; it writes the tested commit and a result for each suite (`test-support/full-run.sh:26-29,68-94,106-141,169-213`). Cached-run has separate per-file execution and small-suite command/input handling (`test-support/cached-run.js:10-24,51-64,142-160`; `test-support/test-cache.js:24-35`).

The ordinary picker reads committed head files and its test map, matches names, imports and globs, then applies shared-file and fallback rules (`test-support/pick-tests.js:87-103,134-190`). The reuse query instead requires a descendant and only plain-mode prose paths; it applies only map entries marked reader, and returns no suites if ineligible (`test-support/pick-tests.js:41-53,104-133,191-198`). This differs from the old map's description of reuse as simply selecting nothing. Tests assert the exact suite count, selections and reuse results (`test-support/test/pick-tests.test.js:27-35,184-222,225-255`).

Not checked: every map entry, cache fingerprint dependency, runtime performance, or unrelated role gates.

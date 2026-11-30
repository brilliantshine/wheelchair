---
slug: fix-settings-browser-flakes
date: 2026-11-30
implemented-by: standard / gpt-6.1-terra (T1)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1)
---

# Completion Report — Fix flaky Settings browser tests under parallel load

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Slow upload test in Chromium (`test.slow()`, remove racy poll + 300 ms sleep, wait for `.lead-names-custom .note` `'1 name: Ada'` 15 s, keep final assertions, unroute in `finally`) | this run | `viewer/test/app-settings.spec.js:561-587` | Chromium `--repeat-each=5` (5/5 passed), full `app-settings.spec.js` (220/220 passed), 3× concurrent Chromium+Firefox `--repeat-each=5` (180/180 passed) |
| §2 Five-tab phone layout test in Firefox (`test.slow()`, 15 s timeout on 5-tab assertion, keep subsequent assertions unchanged) | this run | `viewer/test/app-settings.spec.js:1734-1749` | Firefox `--repeat-each=5` (5/5 passed), full `app-settings.spec.js` (220/220 passed), 3× concurrent Chromium+Firefox `--repeat-each=5` (180/180 passed) |
| §3a Probe bypass header `x-wc-test-probe: 1` on `settings(page)` | this run | `viewer/test/app-settings.spec.js:29` | Full `app-settings.spec.js` (220/220 passed), 3× concurrent Chromium+Firefox `--repeat-each=5` (180/180 passed) |
| §3b Startup readiness wait for `.catview[data-category="${hash}"]` (15 s) in `live refresh`'s `open(page, hash)` | this run | `viewer/test/app-settings.spec.js:1773-1776` | Full `app-settings.spec.js` (220/220 passed), 3× concurrent Chromium+Firefox `--repeat-each=5` (180/180 passed) |
| §3c Deterministic `holdNextRead(page)` with `heldReadSeq`, `activeUnblockers` drained before `unrouteAll` in `afterEach`, `x-wc-held-read` + `window.fetch` `setTimeout(..., 0)` settlement, follow-up gate closed on capture, `inFlight` tracking, `expectFollowup` option, no 400 ms sleep | this run | `viewer/test/app-settings.spec.js:1756-1761,1804-1877` | Full `app-settings.spec.js` (220/220 passed), 3× concurrent Chromium+Firefox `--repeat-each=5` (180/180 passed) |
| §3d Four `holdNextRead` callers updated with `test.slow()`, `:2096` `holdNextRead` before `prefs()`, 15 s timeouts on `:2135`, `:2268`, `:2274`, `read.unblock()` on all four (`expectFollowup: true` on `:2140`) | this run | `viewer/test/app-settings.spec.js:2093-2109,2111-2125,2127-2141,2263-2280` | Full `app-settings.spec.js` (220/220 passed), 3× concurrent Chromium+Firefox `--repeat-each=5` (180/180 passed) |
| Ownership constraint: no edits to `viewer/pages/settings.js` or `viewer/test/firefox-specs.js` | this run | `git diff --stat fca9c01d935a1fc986273730f990c23e46f1d59d..HEAD -- viewer/` touches only `viewer/test/app-settings.spec.js` | Verified via `wc.js diff size` (`lines: 137`, `band: scout`) and scout diff review |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

All four Spec validation commands were run independently by the sub-lead against T1's commits before merging (full worker logs are also preserved in `docs/plans/fix-settings-browser-flakes/reports/T1.md`):

### 1. Slow upload test in Chromium (`--repeat-each=5`)

```bash
npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --project=chromium -g "Custom picked again during a slow upload and another save stays Custom" --repeat-each=5 --reporter=list
```

```text
Running 5 tests using 2 workers

  ✓  1 [chromium] › viewer/test/app-settings.spec.js:561:1 › Custom picked again during a slow upload and another save stays Custom (453ms)
  ✓  2 [chromium] › viewer/test/app-settings.spec.js:561:1 › Custom picked again during a slow upload and another save stays Custom (453ms)
  ✓  3 [chromium] › viewer/test/app-settings.spec.js:561:1 › Custom picked again during a slow upload and another save stays Custom (389ms)
  ✓  4 [chromium] › viewer/test/app-settings.spec.js:561:1 › Custom picked again during a slow upload and another save stays Custom (390ms)
  ✓  5 [chromium] › viewer/test/app-settings.spec.js:561:1 › Custom picked again during a slow upload and another save stays Custom (365ms)

  5 passed (2.8s)
```

### 2. Five-tab phone layout test in Firefox (`--repeat-each=5`)

```bash
npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --project=firefox -g "with every provider on, a phone shows the open ladder without sideways scrolling" --repeat-each=5 --reporter=list
```

```text
Running 5 tests using 2 workers

  ✓  2 [firefox] › viewer/test/app-settings.spec.js:1734:3 › Models: tiers, ladders and notices › with every provider on, a phone shows the open ladder without sideways scrolling (1.2s)
  ✓  1 [firefox] › viewer/test/app-settings.spec.js:1734:3 › Models: tiers, ladders and notices › with every provider on, a phone shows the open ladder without sideways scrolling (1.2s)
  ✓  3 [firefox] › viewer/test/app-settings.spec.js:1734:3 › Models: tiers, ladders and notices › with every provider on, a phone shows the open ladder without sideways scrolling (1.1s)
  ✓  4 [firefox] › viewer/test/app-settings.spec.js:1734:3 › Models: tiers, ladders and notices › with every provider on, a phone shows the open ladder without sideways scrolling (1.1s)
  ✓  5 [firefox] › viewer/test/app-settings.spec.js:1734:3 › Models: tiers, ladders and notices › with every provider on, a phone shows the open ladder without sideways scrolling (1.1s)

  5 passed (6.1s)
```

### 3. Single-file regression check across Chromium and Firefox

```bash
npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --reporter=list
```

```text
Running 220 tests using 2 workers
...
  220 passed
```

### 4. Parallel-load repeatability check (3 concurrent Chromium+Firefox runs, 6 browser workers, 5 repeats each of all 6 fixed tests, distinct `--output` dirs)

```bash
(
  out="$(mktemp -d)"
  trap 'rm -rf "$out"' EXIT
  pids=()
  for i in 1 2 3; do
    npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-settings.spec.js --project=chromium --project=firefox --output "$out/run-$i" -g "Custom picked again during a slow upload and another save stays Custom|with every provider on, a phone shows the open ladder without sideways scrolling|a refresh read that lands after a save never undoes it|a late reserved-provider read never undoes a balancing save|a late model re-read never undoes a newer save|a late legacy notice re-read never undoes a newer save" --repeat-each=5 --reporter=list &
    pids+=($!)
  done
  fail=0
  for pid in "${pids[@]}"; do wait "$pid" || fail=1; done
  exit "$fail"
)
```

```text
  60 passed (31.1s)
  60 passed (31.3s)
  60 passed (31.7s)
exit 0
```

### 5. Verification Attempt 1 & Pre-push full run (`bash test-support/full-run.sh`)

- **Verification Attempt 1 (`wc-cfef085b7bc2-verifier`, `claude / claude-opus-5-5`):** `VERDICT: PASS` on commit `e9a316409398b77d32b43a2d1032266b95b2110c` (0 gaps, 0 rare paths). All four Spec validation commands and the picker command (`npm --prefix viewer run test:browser -- app-settings.spec.js`) passed.
- **Full run (`bash test-support/full-run.sh`, run 2 — `full-run-2/summary.txt`):**

```text
commit e9a316409398b77d32b43a2d1032266b95b2110c
suite viewer-browser exit 1 seconds 450
suite viewer-node exit 1 seconds 103
suite machine exit 1 seconds 161
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 17
suite install exit 0 seconds 51
suite sudo-helper exit 1 seconds 9
```

- **Settings coverage in full run:** Every test in `viewer/test/app-settings.spec.js` passed across both Chromium and Firefox under full 8-suite parallel load in both `full-run-1` and `full-run-2` (0 Settings failures).
- **Failures confirmed already on `main` (comparison commit `fca9c01d935a1fc986273730f990c23e46f1d59d`, exact same test and error):**
  - `viewer-node` (2/1155 failed): `viewer/test/app-slug.test.js:44:1` (`a plan directory committed on the thread branch is found against its upstream`) and `viewer/test/app-slug.test.js:66:1` (`a file committed into an existing plan directory does not claim that plan`) — both fail with `AssertionError [ERR_ASSERTION]: actual: [], expected: ['new-thing']` on `fca9c01d`.
  - `machine` (3/1014 failed in `full-run-2`):
    - `machine/test/aside-turns.test.js:153:1` (`Pi asides validate, fork, resume, settle and redact`) — `'failed' !== 'ok'` on `fca9c01d`.
    - `machine/test/harness-install.test.js:13:1` (`detached install routes persist through service restart and validate`) — `1 !== 22` on `fca9c01d`.
    - `machine/test/kimi.test.js:166:1` (`new login clears previous result and uses exact target`) — `Error: Kimi Code is not installed` on `fca9c01d`.
  - `sudo-helper`: `python3 -m unittest discover -s sudo-helper/test` passed 9/9; `bash sudo-helper/test/install-test.sh` exited 1 on `fca9c01d`.
- **Untouched browser parallel-load flakes (`viewer-browser`, accepted per Collin's choice to finish and open the PR):**
  - `viewer/test/background-network.spec.js:101:1` (`native candidate completion cannot replace newer candidate or Remove`, `Expected: true / Received: false` at line 108; failed in `full-run-1` and `full-run-2`).
  - `viewer/test/app-handoff.spec.js:21:1` (`export reason, confirmation and filename`; failed in `full-run-2`).
  - `viewer/test/app-views.spec.js:690:1` (`discovery refresh rejects superseded results and retries failures`, `Timeout: 5000ms` at line 722; failed in `full-run-2`).
  - None of these three spec files (or their production code) were modified by this branch (`git diff --stat fca9c01d..HEAD -- viewer/` touches only `viewer/test/app-settings.spec.js`). `viewer/test/background-network.spec.js:101:1` passed 5/5 on HEAD and 30/30 on `fca9c01d` outside `full-run.sh`.

## Known gaps / residual risks

None in `viewer/test/app-settings.spec.js`. Pre-existing baseline failures on `main` (`fca9c01d`) and untouched browser parallel-load flakes observed during `full-run.sh` are documented above and accepted per Collin's choice to finish and open the PR.

## Remediation rounds

*(None yet.)*

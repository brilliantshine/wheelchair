---
slug: split-app-sessions
date: 2026-12-29
implemented-by: standard (gpt-6.1-terra; effort high for T2 and T5, tier default for T1, T3, T4 and T6), sub-lead (claude) for one import path in split.js and eight rows of the shared-field table
verified-by:
  - round: 1
    lane: verifier (gemini, gemini-4-neon)
    checks: standard (gpt-6.1-terra)
---

# Completion Report — Split up the app file that starts agents and delivers their messages

`viewer/app/sessions.js` went from 6,260 lines to a front door of 101. Its functions are now in 40
files under `viewer/app/sessions/` (called `S/` below). Base for every comparison: `420b4c516`
(full: `420b4c51699f62dc876ee6b658d4446a2c0179b9`). Built code checked at `e067e210c` unless a row says otherwise.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 40 files, names, jobs | this run | `S/*.js`; largest `S/start.js`, 461 lines | `compare.js` (file set, owner of each declaration, job comment); code-checks |
| S2 design (a), front door | this run | `viewer/app/sessions.js` | `compare.js`; `viewer/test/sessions-modules.test.js` |
| S2 load rules 1-4 | this run | first lines of each file, for example `S/event.js:3`; bottom export, for example `S/quota-pools.js` | `compare.js`; `split.js` refuses a const export in a loop; load test |
| S3 one copy of each module-level value | this run | `S/delivery-wakes.js:19`, `S/roster-poll.js:35`, `S/queue-retries.js:111`, `S/message-watch.js:14`, `S/usage-holds.js:35`, `S/applied-trace.js` | `compare.js` |
| S3 shared-field table, scan repeated | this run | `viewer/AGENTS.md`, Shared fields | scan in `reports/T4.md`; scout check against source; eight rows corrected |
| S4 loop over `STEPS`, exact signature | this run | `S/event.js:10-17` | `compare.js` |
| S4 steps 1-5 | this run | `S/event-intake.js:20,58,115,178,264` | `compare.js` |
| S4 steps 6-8 | this run | `S/event-limits.js:21,84,128` | `compare.js` |
| S4 steps 9-11 | this run | `S/event-turns.js:24,87,159` | `compare.js` |
| S4 steps 12-15 | this run | `S/event-finish.js:48,97,170,233` | `compare.js` |
| S4 other long functions move whole | this run | for example `S/start.js`, `S/deliver.js` | `compare.js`; code-checks |
| S5 only the listed differences | this run | exact list in `compare.js` | `compare.js` |
| S6 scripts and proof | this run | `split.js`, `manifest.js`, `compare.js` in this folder | below |
| S6 taking in main | this run | `split.js` | not needed: `origin/main` was still the base after a fetch on 2026-12-29 |
| S7 picker entry | this run | `test-support/test-map.json:2` | `test-support/test/pick-tests.test.js:167` |
| S7 guide, 29 references | this run | five pages in `docs/guide/`, by `remap-guide.js` | rerun gives no change; each opened (`reports/T4.md`) and again by a scout |
| S7 routers and comments | this run | `viewer/AGENTS.md`; `connectors/contract.js:22`; `machine/test/name-guard.test.js:28` | one row per file, every path exists |
| S8 tasks | this run | T1 to T4 done; T5 and T6 added for the Check Once Built rows | PLAN.md Log |
| S9 validation | this run | below | below |

## Deviations from plan

- The four Antigravity names are imported as `const { antigravitySelection: { ... } } = require('../../../connectors')`. S5 item 2 says "required directly". Requiring `connectors/agy/selection.js` itself breaks the name guard, so the names come from the same object through the connectors module.
- `S/event.js` is 17 lines, not the trial's 40; the other files are within 12 lines of their estimates. `send-now.js`, `manual-retry.js`, `session-lookup.js` and `stop.js`, which were not in the trial, kept the load rules, so S1 is unchanged.
- The picker now selects 83 viewer Node files for `sessions.js`, not 82: the new load test also matches it by name.
- `compare.js` accepts two shadowed imports, `session` in `stop.js` and `event` in `verifier-recovery.js`. Both inner names were in the base, and the lead decided nothing is renamed. It works them out from the base and prints them.
- The S9 row "every command `pick-tests.js` prints" is covered by the full run: the change touches `test-support/`, so the picker prints every suite.
- `remap-guide.js` and `checks/` are kept in this folder with the other scripts. The Spec does not name them.

## Routers

`viewer/AGENTS.md`: the `sessions.js` row now says it is the only entrance, `wc.js` has its own row, each new
file has a row, the load rules and the owner of the step order are stated, and a Shared fields section names
owners and other writers. The `message-start.js` row names the files that now hold what it mentioned.
No other router named the moved code.

## Validation evidence

At `e067e210c`, with `WHEELCHAIR_LINT_MODULES` holding eslint 9.39.5, espree 10.4.0 and globals 17.15.1:

```text
$ node docs/plans/split-app-sessions/compare.js --base 420b4c51699f62dc876ee6b658d4446a2c0179b9
passed; accepted base shadows: viewer/app/sessions/stop.js: stopManagedSession: session; viewer/app/sessions/verifier-recovery.js: applyStagedRecovery: event
compare exit 0

$ node test-support/code-checks.js
warning: 234 files exceed 500 lines
warning: 260 functions exceed 100 own lines
warning: viewer/app/sessions/event-turns.js:159 function applyTurnEnd has 139 own lines (new function; aim for 100)
warning: skipped pyflakes: pyflakes is not installed
code checks: passed
```

`--require-all` was not used because pyflakes is not installed here. This change has no Python.
Rerunning `split.js` and `remap-guide.js` changed nothing.

Breakages made by the sub-lead, each alone on its own clone of the real tree. The eight S9 ones are marked *.

```text
OK  untouched exit 0 | passed
OK  changed token * exit 1 | queue.js: enqueue: syntax tree differs
OK  newline after return * exit 1 | session-lookup.js: session: syntax tree differs
OK  steps swapped * exit 1 | event.js: STEPS: order differs
OK  dropped ctx write * exit 1 | event-intake.js: matchTurn: write-back differs
OK  dropped ctx read * exit 1 | event-finish.js: compact: undefined name
OK  changed import * exit 1 | event-limits.js: applyLimit: binding endTurn differs
OK  removed export * exit 1 | sessions.js: exports: names or order differ
OK  swapped bindings * exit 1 | sessions.js: sendNow: export does not resolve to original declaration
OK  second WeakMap * exit 1 | WeakMap: expected 5, found 6
OK  nested import other name exit 1 | usage-holds.js: binding PHYSICAL_PROVIDER differs
OK  event default changed exit 1 | event.js: event: signature or loop shape differs
OK  loadReadings rebuilt exit 1 | event-limits.js: attributeLimit: original statements differ
OK  comment removed exit 1 | manual-retry.js: retryOrdinaryHead: comments differ
OK  front door required lazily exit 1 | work-reads.js: require: front door forbidden
```

(File paths shortened. The author's own 24 breakages are in `reports/T2.md`.)

The 18 test files named in S9 plus `sessions-modules.test.js`, in one run: 577 tests, 577 passed, 0 failed, 0 skipped.
`pick-tests.test.js`, `name-guard.test.js` and the other three machine files the picker selects: 97 tests, 97 passed, 0 failed, 0 skipped.
The whole viewer Node suite passed at `b4fc16a3f` (5,236 tests, 0 failed), before five import lines changed.

### Check Once Built

Scripts in `checks/`. Each passes on the old code too, and `reports/T5.md` and `reports/T6.md` show each failing when the behaviour is broken.
Run on the split at `e067e210c` by the sub-lead with isolated servers, state folders and fakes.

| # | Result | Command | Evidence |
|---|--------|---------|----------|
| C1 | pass | `node --test docs/plans/split-app-sessions/checks/c1-order-after-restart.test.js` | Three messages wait through a real hub restart; each turn end releases exactly the next one |
| C2 | pass | `... checks/c2-no-double-send.test.js` | The answer is held, the hub restarts, the receipt is looked up and settled; the machine saw the message once, then the second one |
| C3 | pass | `... checks/c3-turn-end-report.test.js` | The event is on disk before anything is sent; one report, then the queued message; a replay sends nothing |
| C4 | pass | `node docs/plans/split-app-sessions/checks/c4-update.js --from 420b4c516 --to HEAD` | Below |
| C5 | pass | `... checks/c5-ready-lead.test.js` | The real retry route ignores a different launch, then saves ready and sends the message once |

```text
old viewer 3936405 saved thread 72d4148cfc6a
from 420b4c51699f62dc876ee6b658d4446a2c0179b9 to e067e210c1aed0f65a52d6fa5a19526bf21d986d
real updater and installer succeeded
loaded 40 target session modules in process 3936914
new viewer 3936914 reports e067e210c1aed0f65a52d6fa5a19526bf21d986d and serves saved thread 72d4148cfc6a
```

### Full run and later checks

Both full runs below tested `877d6d3bcc91117f4b617efe739d82ac6043cabf`, the commit the verifier passed.

**Run 2, the passing full run** (`summary.txt`, unedited):

```
commit 877d6d3bcc91117f4b617efe739d82ac6043cabf
suite viewer-browser exit 0 seconds 1
suite viewer-node exit 0 seconds 16
suite machine exit 0 seconds 15
suite test-support exit 0 seconds 72
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 29
```

It used the runner's file cache, mostly filled by run 1 on the same commit: machine 141 of 143 files
cached, viewer-node 215 of 216, viewer-browser 83 of 83, test-support 10 of 12. The codex, install,
sensitivity, sudo-helper and secret-helper suites were cached whole. A failed file is never cached,
so `service-live-restart.test.js` really ran, and passed.

**Run 1, not a pass** (`summary.txt`, unedited):

```
commit 877d6d3bcc91117f4b617efe739d82ac6043cabf
suite viewer-browser exit 0 seconds 978
suite viewer-node exit 0 seconds 547
suite machine exit 1 seconds 591
suite test-support exit 0 seconds 77
suite sensitivity exit 0 seconds 1
suite codex exit 0 seconds 28
suite install exit 0 seconds 43
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 1
suite code-checks exit 0 seconds 32
```

- Two of the 45 tests in `machine/test/service-live-restart.test.js` failed. The runner keeps only the last 40 lines of a failed file, so their names and errors are lost.
- That file does not load `viewer/app/sessions.js`. The build's only changes under `machine/` and `connectors/` are the path in `name-guard.test.js:28` and a comment at `connectors/contract.js:22`.
- Reruns at `877d6d3bc`: 11 of 11 passed (3 alone, 8 at once).
- Reruns at the comparison commit `420b4c516`: 10 of 11 passed. One of the 8 run at once failed test 40, "aborted idle start kills a pane that becomes ready late without emitting ready", with `listen EADDRINUSE`, then hung until its 400 s limit.
- Cause of that base failure: `machine/test/helpers/service-fixture.js:86` finds a free port, releases it and binds it later, so another process can take it. This build does not change that file.
- Run 1's two failures were probably the same thing, but without their names that is not proven. The pass rests on run 2, not on this explanation.

Focused checks on later commits: none. Later commits change only plan files.

## Known gaps / residual risks

- Any file in the folder can still call any other (D4). An owner in the shared-field table is a documented label; nothing enforces it.
- `startSessionAttempt`, `deliver`, `deliverEnrolled` and `applyLegacyResult` stay over 200 own lines (D5).
- `viewer/test/app-hub-delivery.test.js:523` copies the working `sessions.js` into a clone of the last commit. Uncommitted edits to files in the new folder are not copied, so that one test sees them only after a commit.
- Guide citations that supported their sentence only weakly before the split still do; `reports/T4.md` lists them.
- The comment at `viewer/test/app-quiet.test.js:1952` names `sessions.js` for saved data from an old commit, and is right as history.
- No bug in the moved code was noticed.
- `machine/test/service-live-restart.test.js` can fail on a busy machine, on the base commit too (see Full run and later checks). Not fixed here.

## Remediation rounds

None.

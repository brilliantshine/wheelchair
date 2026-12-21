---
slug: full-run-time-limits
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-21
---

# Make the full test run finish in time

**Idea:** `IDEA.md`. **Map:** `MAP.md`.

## Open Questions

(None.)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode two-part, chosen before PLAN.md existed. | Another thread is blocked; get the run finishing first, harden after. | user |
| 2 | "Enough room" means each suite finishes in at most 75% of its limit when run in a full run on a 12-core machine. | Gives a few weeks of test growth before the limit bites again; matches IDEA's headroom wish. | defaulted |
| 3 | Split `viewer/test/app-hub.test.js` (222 serial tests) and `viewer/test/project-lead.test.js` (119) into several files by section, moving their local helpers to a shared helper. | They are the last files still running when viewer-node times out; Node runs files in parallel but tests inside a file one at a time. No test is removed or changed in what it checks. | defaulted |
| 4 | Measure and cut the per-process overhead `test-support/detached-preload.js` adds (20 ms poll gate, anchor shell) without weakening its orphan cleanup guarantees. | machine jumped 205 s → 698–905 s the day it was introduced (MAP.md). | defaulted |
| 5 | Load-only failures are fixed by the `load-flaky-tests` rules: event waits and wider good/bad gaps, never looser assertions, never re-runs. | Earlier plan's settled rules; IDEA asks these stop failing. | defaulted |
| 6 | Run `viewer-browser` last, alone, after every other suite, instead of beside them. | Limits are per suite; without the browser beside them viewer-node took 761 s and machine 885 s. The whole run may get somewhat longer. Supersedes `faster-full-runs` D2. | user |
| 7 | Also split `machine/test/service.test.js` (238 serial tests). | Alone, machine takes 885 s against a 900 s target (75% of 1200 s); its largest serial file is the likely straggler. | defaulted |
| 8 | Reusing one server per Node test file (`allowReset`) and a near-limit warning in the summary are deferred. | Not needed for the run to finish once the browser is out of the way and the big files are split; hardening for the follow-up. | defaulted |

## Spec

### Goal and acceptance

`bash test-support/full-run.sh <log-dir>` on a 12-core machine finishes with every suite
inside its existing limit (viewer-browser 3600 s, viewer-node 900 s, machine 1200 s, others
600 s), and each suite's `seconds` in `summary.txt` is at most 75% of its limit (D2). No
limit changes. No test is removed, skipped or changed in what it asserts; every test that
ran before still runs (same test names and count per suite; moved tests keep their names).
The 75% check is read from the `summary.txt` of the full run that covers the push; a suite
over 75% is a gap for the build to fix within this Spec (for example by splitting the next
slowest serial file the same way as S3).

Non-goals: raising limits; re-running failed tests; fixing failures that also fail on the
base commit when run alone (for example `app-planning-remote-single`, the comparison and
folder-tools launch cases, char-hook `bridge_started_at`), which are listed in
`wc/ddcc3cfa3989:docs/plans/lead-start-handoff-file/COMPLETION.md`; changing how the reuse
query or test picker decide coverage.

### S1. Browser suite runs last

`test-support/full-run.sh` runs `viewer-node`, `machine`, `test-support`, `sensitivity`,
`codex`, `install`, `sudo-helper`, `secret-helper` in that order, then `viewer-browser`, each
in the foreground through `supervised-run.js` with its current limit and label. Nothing runs
beside another suite. Everything else stays: the dirty-tree refusals, the `flock` queue and
holder line, `WHEELCHAIR_FULL_RUN=1`, `WHEELCHAIR_NODE_CONCURRENCY` choice, the progress
lines (`::wheelchair-progress::suites <done> 9`, counting up as each suite ends), the per
suite `printf` line, a failing suite not stopping later ones, the exit code, and the
`summary.txt` format and line order (`viewer-browser` first, as today).

- A TERM/HUP/INT stops the one running suite's process group with the existing 45 s grace
  then KILL, writes no `summary.txt`, and exits 1. The `.browser-result.$$` side file and
  the background browser job go away.
- `browser-workers.js` is unchanged; because no other suite of this run is live, a lone full
  run gets `min(6, floor(cpus/2))` workers (6 on 12 cores).
- Update `test-support/test/full-run.test.js`: the overlap assertion (`:139`) becomes
  "viewer-browser starts after secret-helper ends"; signal and lock tests that wait for both
  `viewer-browser start` and `viewer-node start` wait for the running suite instead and
  still assert it is stopped and no summary is written. The holder-SIGKILL test keeps
  asserting the lock is held until supervised payloads exit.
- Update `docs/maps/full-test-runs.md:8` (it says the browser starts in the background).

Validation: `node --test test-support/test/full-run.test.js test-support/test/browser-workers.test.js`.

### S2. Cheaper supervised process start

`test-support/detached-preload.js` gates each `detached: true` spawn/fork until the
supervisor registers its process group; the gate polls for a file every 20 ms through
`/bin/sleep` in a shell loop (`GATE_SCRIPT`, `GATE_SHELL_SCRIPT`) or `Atomics.wait` in a
fork. Reduce the cost each gated start adds, keeping its guarantees: the child runs no
payload before its group is registered; it exits 1 if not released within 2 s; anchors and
group identity work as today; orphan cleanup after a holder SIGKILL still works.

- First measure: write the median added latency per gated spawn (before and after) and
  machine-suite seconds run alone (before and after) into the build report.
- Allowed approaches include releasing the gate by an event instead of polling (for example
  the parent writing to an inherited pipe the gate blocks on) or a much shorter first poll;
  the choice is the worker's, recorded in the report with the numbers. If no approach cuts
  the cost without weakening a guarantee, say so with the numbers and leave it.
- Existing tests in `test-support/test/supervised-run.test.js` and
  `test-support/test/under-load.test.js` keep passing unchanged in what they assert.

Validation: `node --test test-support/test/supervised-run.test.js test-support/test/under-load.test.js test-support/test/full-run.test.js`.

### S3. Split the big serial test files

Node runs test files in parallel but the tests inside a file one after another. Split:

- `viewer/test/app-hub.test.js` (222 tests) into files named `viewer/test/app-hub-<section>.test.js`;
- `viewer/test/project-lead.test.js` (119 tests) into `viewer/test/project-lead-<section>.test.js`;
- `machine/test/service.test.js` (238 tests) into `machine/test/service-<section>.test.js`.

Rules: group by the feature the tests exercise, about 25-45 tests per file; the original
file is deleted (no file keeps the old name). Test bodies and names are moved verbatim;
the only edits are imports. File-local helpers used by more than one new file move to
`viewer/test/helpers/app-hub.js`, `viewer/test/helpers/project-lead.js` or
`machine/test/helpers/service.js` (create these); a helper used by one new file stays in it.
Tests that change process globals (`app-hub.test.js` `process.env.PATH` at `:919-927` and
`global.setInterval` at `:4196-4338`; any in `service.test.js` that edit `process.env`) keep
their save-and-restore and stay in a file with the tests they shared state with.

Update every reference to the old paths: `test-support/test-map.json` (`service.test.js` at
`:28` and `:352` becomes every `service-*.test.js` file it now covers), the comment in
`viewer/test/app-accounts.spec.js:6`, and maps. `docs/plans/` history is not edited.

Check of no loss: the build report lists, for each original file, its test count and the
sorted test names, and the same for the union of its new files; they must be identical
(`node --test --test-reporter=tap <files>` lines `ok|not ok N - <name>`; compare
`HEAD~` vs new).

Validation:
`node --test --test-concurrency=4 viewer/test/app-hub-*.test.js`;
`node --test --test-concurrency=4 viewer/test/project-lead-*.test.js`;
`node --test --test-concurrency=4 machine/test/service-*.test.js`;
`node --test test-support/test/pick-tests.test.js`;
`node test-support/pick-tests.js --base <base> --json` lists the new machine service files
for a change to `machine/lib/archive-confirmed.js`.

### S4. Load-only failures

In the build's full runs, every failure that passes when that test is run alone on the same
commit is fixed under D5 (event waits instead of sleeps, wider good/bad gaps, deadlines
instead of fixed waits; never looser assertions, never re-runs). Known ones to check first,
from `wc/ddcc3cfa3989`'s COMPLETION.md: `test-support/test/full-run.test.js` and
`supervised-run.test.js` timing/overlap tests; `viewer/test/app-follow-through-r19-check.test.js`
"multi-repo head change refuses Check before stub" (`202 !== 422` at `:179`, a race in the
test); `machine/test/service.test.js` "manual Typing" and the three "confirmed Archive orders
successor initialization" cases (now in a `service-*` file). Others listed there
(machine pi-turns, screen, server-lines, folder-tools-launch; viewer app-hub verifier report,
app-native-pilot, app-native-special, app-handoff-restart held peer messages,
app-codex-missed-turn-end) are fixed only if they fail in the build's full runs.

Validation: each fixed test file run alone with `node --test <file>`; the commands are
listed in the build report.

### Mockups

None (no visible change).

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| 1 | Reuse one server per Node test file (`allowReset` + `ctx.reset()`, as 59 browser specs do) in the heaviest viewer Node files. | Extra headroom, not needed once S1 and S3 land. | planning | 0 of 215 viewer Node files reuse a server; 103 start one per test (MAP.md). |
| 2 | Warn in the full-run output when a suite passes 75% of its limit. | Early warning, not needed for the run to finish. | planning | `summary.txt` already has seconds; keep its format unchanged. |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

### Round 1 — 2026-12-21

**Lanes:** intent (claude preferred); mechanics (other family); cross-family: yes.

**Input:** `aa5bd8947`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

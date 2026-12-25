---
slug: full-run-time-limits
date: 2026-12-22
implemented-by: "standard (T1: gemini-3.8-flash-high); standard (T2-T7: gpt-6-luna); light (T6 attempt 3: gpt-6-luna); standard effort xhigh (T8: gpt-6-luna); sub-lead claude-opus-5-5 (one-line test edit, commit 2df455229)"
verified-by: []
---

# Completion Report — Make the full test run finish in time

Written for a hostile reviewer: every claim checkable, no claim without evidence.

Integrated build checked: `ea418080a` (merge-base with `main`: `63d567e95`). Task reports are
in `docs/plans/full-run-time-limits/reports/T1.md` … `T8.md`; acceptance notes and every choice
are in PLAN.md's Log.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 suites run in order viewer-node, machine, test-support, sensitivity, codex, install, sudo-helper, secret-helper, viewer-browser, all foreground | this run | `test-support/full-run.sh:129-137` | `full-run.test.js` (S1 validation, 30/30 below) |
| S1 summary index unchanged (viewer-browser 0), progress counts 1..9 in run order | this run | `test-support/full-run.sh:91-117` (`completed` counter), `:129-137` | `full-run.test.js` summary/progress tests |
| S1 TERM/HUP/INT stop the one running suite (45 s grace, KILL), no summary, exit 1; side file and background job removed | this run | `test-support/full-run.sh:35-52` | `full-run.test.js` TERM/HUP, active INT, queued TERM tests |
| S1 flock queue, holder line, dirty-tree refusals, `WHEELCHAIR_FULL_RUN=1` kept | this run (kept) | `test-support/full-run.sh:26-29,56-82` | `full-run.test.js` serial lock, dirty tracked tree tests |
| S1 Node concurrency `min(6,max(2,floor(cpus/2)))` in a full run, `cpus/3` otherwise, positive-integer override wins | this run | `test-support/node-concurrency.js:5-16` | `node-concurrency.test.js` |
| S1 `browser-workers.js` unchanged | this run (unchanged) | `git diff 63d567e95 -- test-support/browser-workers.js` is empty | `browser-workers.test.js` |
| S1 test updates: overlap assertion, signal/lock waits, `stop_stub`, holder-SIGKILL rewrite with direct lock-held checks | this run | `test-support/test/full-run.test.js:134,145,174,55-58,292-470` (`flock -n` checks `:449,:457`) | S1 validation |
| S1 map `docs/maps/full-test-runs.md:8` | this run | `docs/maps/full-test-runs.md:8,25-26` | read |
| S2 measure before/after | this run | `reports/T2.md` Measurements | gated spawn median 47.15 → 28.19 ms; machine suite alone 1010 s → 780 s (uncontrolled, see risks) |
| S2 cheaper gates, same give-up times and actions | this run | anchor gate `test-support/process-ownership.js:11` (1 ms ×19 then 20 ms, limit 270 ≈ 5 s); `acquireAnchoredGroupSync` `:413` `sleepSync(1)` against unchanged deadline; watchdog gate `test-support/detached-preload.js:12` (limit 120 ≈ 2 s); fork gate `:11,34-42` 1 ms poll, unchanged 2 s deadline; unused `GATE_SHELL_SCRIPT` removed | `supervised-run.test.js`, `under-load.test.js` unchanged and passing; new `test-support/test/gate-polling.test.js` (hold until release; 5 s timeout skips payload) |
| S3 split `viewer/test/app-hub.test.js` | this run | `viewer/test/app-hub-{cards,delivery,planning,runtime,sessions,threads}.test.js`, `viewer/test/helpers/app-hub.js` | 224 tests both sides, sorted names identical (`reports/T3.md`); line-multiset diff vs `63d567e95` shows only import lines changed |
| S3 split `viewer/test/project-lead.test.js` | this run | `viewer/test/project-lead-{actions,consultation,lifecycle,recovery}.test.js`, `viewer/test/helpers/project-lead.js` | 119 top-level (123 results) both sides, names identical (`reports/T4.md`) |
| S3 split `machine/test/service.test.js` | this run | `machine/test/service-{archive-and-journal,core,hooks-and-restart,modes-and-accounts,succession,uploads-and-handoff,worktrees}.test.js`, `machine/test/helpers/service.js` (`noWsl` via `path.join(__dirname,'..')`) | 255 results both sides, names identical (`reports/T5.md`) |
| S3 global-state tests keep save/restore and stay together | this run | `viewer/test/app-hub-threads.test.js:102-110` (PATH), `viewer/test/app-hub-runtime.test.js:836-978` (setInterval); service `withEnv` in helper | split validations |
| S3 reference updates | this run | `test-support/test-map.json:15,28,352`; `test-support/test/pick-tests.test.js:170,188,202`; `machine/AGENTS.md:10`; `viewer/test/app-accounts.spec.js:6`; 23 `docs/maps/*.md` | S3 git grep (below) prints nothing besides unrelated files; `pick-tests.test.js` 23/23; scripted check of all 88 full and 19 continuation map references against a line-exact old→new resolver |
| S4 r19-check race | this run (checked, unchanged) | — | did not reproduce alone or under 12 CPU hogs (`reports/T7.md`); left for the full run per S4 |
| S4 manual Typing (legacy, managed-turn) | this run | `machine/test/service-core.test.js:84-85,244` (`FAKE_SESSIONS` live session), `:105` (wait for ready), `:106` (activity sampler held out), 30 s gate deadlines | alone 45/45; under load: see risks |
| S4 confirmed Archive orders successor initialization (×4 phases) | this run | `machine/test/service-succession.test.js:209-210` 30 s gate deadlines | 28/28 alone and under load (`reports/T7.md`) |
| S4 test-support timing tests | this run (checked) | holder test lock checks above | `full-run.test.js` 15/15 and `supervised-run.test.js` 41/41 alone and under load (`reports/T7.md`) |
| Acceptance: every suite ≤ 75% of its limit in a full run | pending | — | full run after verification (step 4) |

## Deviations from plan

- S3 no-loss check: each original was run in the worker's worktree before deletion, after
  `git diff --quiet 63d567e95 -- <file>` confirmed it was byte-identical to the merge-base,
  instead of a separate checkout of the merge-base. Same content.
- `machine/test/helpers/service.js` exports the first of the original's two `withEnv`
  definitions (`:1155`); in the original module the later one (`:1519`) won. Both set the given
  variables and restore prior values (deleting previously unset ones).
- `test-support/process-ownership.js` / `detached-preload.js`: give-up times are kept by raising
  try limits (shell gates) or by unchanged wall-clock deadlines (fork gate, anchor wait).

## Routers

`machine/AGENTS.md:10` now names the split `machine/test/service-*.test.js` files instead of
`machine/test/service.test.js`. No other router named a file this change touched.

## Validation evidence

Integrated build `ea418080afbab78fa92d8e61acbe4efc42168060`, each Spec validation command run once by the sub-lead:

```text
S1  node --test test-support/test/full-run.test.js test-support/test/browser-workers.test.js test-support/test/node-concurrency.test.js
    exit 0 # tests 30 # pass 30 # fail 0
S2  node --test test-support/test/supervised-run.test.js test-support/test/under-load.test.js test-support/test/full-run.test.js test-support/test/gate-polling.test.js
    exit 0 # tests 62 # pass 62 # fail 0
S3  node --test --test-concurrency=4 viewer/test/app-hub-*.test.js
    exit 0 # tests 224 # pass 224 # fail 0
S3  node --test --test-concurrency=4 viewer/test/project-lead-*.test.js      (glob includes older project-lead-* files)
    exit 0 # tests 155 # pass 155 # fail 0
S3  node --test --test-concurrency=4 machine/test/service-*.test.js          (glob includes service-own-paste)
    exit 0 # tests 261 # pass 261 # fail 0
S3  node --test test-support/test/pick-tests.test.js
    exit 0 # tests 23 # pass 23 # fail 0
S4  node --test viewer/test/app-follow-through-r19-check.test.js
    exit 0 # tests 15 # pass 15 # fail 0
S4  node --test machine/test/service-core.test.js
    exit 0 # tests 45 # pass 45 # fail 0
S4  node --test machine/test/service-succession.test.js
    exit 0 # tests 28 # pass 28 # fail 0
```

S3 grep check on the integrated build:

```text
$ git grep -n -e app-hub.test.js -e project-lead.test.js -e service.test.js -- ':!docs/plans' ':!docs/proposals' \
    | grep -vE 'machine/test/(project-lead|comparison-service|win-service|win-tool-service)\.test\.js'
(no output)
```

S3 no-loss name comparisons: app-hub 224 = 224, project-lead 123 results / 119 top-level = same,
service 255 = 255; `diff` of sorted names empty in each. The sorted name lists and counts for
each original and its split files are in `docs/plans/full-run-time-limits/test-names.md`.

Check Once Built: the plan has no rows.

### Full run and later checks

The final full run tested `54ff5d28a`. That commit has the code verification attempt 9 checked (`47ce6bc1b`), plus one PLAN.md Log line. Both verifiers passed.

```text
commit 54ff5d28a8f24fe4a8df595ec1241748bc1cc541
suite viewer-browser exit 1 seconds 2076
suite viewer-node exit 1 seconds 490
suite machine exit 1 seconds 628
suite test-support exit 0 seconds 211
suite sensitivity exit 0 seconds 8
suite codex exit 0 seconds 22
suite install exit 0 seconds 117
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 36
```

| Suite | Seconds | Limit | Share |
|---|---|---|---|
| viewer-browser | 2076 | 3600 | 57.7% |
| viewer-node | 490 | 900 | 54.4% |
| machine | 628 | 1200 | 52.3% |
| test-support | 211 | 600 | 35.2% |
| install | 117 | 600 | 19.5% |
| codex | 22 | 600 | 3.7% |
| secret-helper | 36 | 600 | 6.0% |
| sudo-helper | 10 | 600 | 1.7% |
| sensitivity | 8 | 600 | 1.3% |

Every suite is within 75% of its limit. The load average was 0.9-1.6 at the start.

Every failing test was confirmed on the comparison commit 63d567e95, with the same test and error:

- **viewer-browser:** 3486 passed, 61 skipped, 6 failed. The 6 are `app-settings.spec.js:781` (Aside access radiogroup not found) and `background-settings-surfaces.spec.js:124` desktop and phone (permission `.models > section` not found), each in Chromium and Firefox. They were reproduced at 63d567e95 in Remediation 4.
- **viewer-node:** 22 failing lines, identical to the run on `b842e76ab`. That run's list matches Remediation 5's run, all confirmed on the base (the Spec's known non-goals: app-planning-remote-single, comparison-publication-integration, app-planning-approval S1, app-planning-experience S4, comparison-launch, folder-tools-launch).
- **machine:** 7 failing lines, identical to that same set (planned verifier launch and recovery, shared refresh deadline, native drafter), all confirmed on the base.

The earlier full runs (`2b9986048`, `964840516`, `b842e76ab`) are superseded. Their failures are covered by Remediations 4, 5 and 8.

## Known gaps / residual risks

- Manual Typing under artificial load: after T8, the sub-lead's first batch of 5 loaded runs of
  the two cases had 2 failures (one per case; error text not captured); two later batches of 6
  runs each passed 12/12. The test may still fail rarely under heavy load; the full run will show it.
- S2 machine-suite timings were taken while other agents ran tests and while source was edited,
  so 1010 s → 780 s is not a controlled comparison. The per-spawn benchmark (47 → 28 ms median)
  is the cleaner number.
- Load-only failures seen once during this build and not reproduced alone: app-hub "a verifier
  report from its transcript reaches the lead as its result", project-lead "HTTP list poll can
  finish while a large project read is scanning" (120 s timeout on the original under
  concurrent load), service "Codex researcher…" was a real split defect, fixed in T5.
- The 75% headroom target was met in the final full run (highest share: viewer-browser, 57.7%).
- Both verifiers of attempts 7-9 ran on claude: at the user's rule there was no gpt and no gemini, and a kimi request was placed on gemini.
- Two one-off Firefox failures seen in workers' loaded runs (`app-mockups.spec.js:1055` and `app-project-tools.spec.js:1170`) have not appeared in any full run.

## Remediation rounds

### Remediation 1

Verification attempt 1 (`775fe0ff7`): claude verifier PASS, gpt verifier FAIL with 4 gaps (`REMEDIATION-1.md`). Lead's answer: gap 1 (S2 quiet-machine re-measure) deferred as PLAN.md Deferred #3, source verification; gaps 2-4 fixed:

- Gap 2 (T9): `docs/plans/full-run-time-limits/test-names.md` — sorted names, counts and empty diffs for app-hub (224), project-lead (123 results), service (255), originals run from `63d567e95` content.
- Gap 3 (T10): `docs/maps/machine-hub-delivery-spools.md:70` cites `machine/test/service-uploads-and-handoff.test.js:402` (event timeout), `machine/test/service-core.test.js:490` (card spool order), `machine/test/service-worktrees.test.js:170,274,311` (forwardSession windows).
- Gap 4 (T11): `docs/maps/full-test-runs.md:22` and `docs/maps/load-sensitive-tests.md:18` describe the 1 ms fork gate (2 s deadline), 1 ms x19 then 20 ms shell gates (120 / 270 tries) and 1 ms anchor-file wait; `grep -n '0\.02\|GATE_POLL_MS = 20\|sleepSync(10)' docs/maps/*.md` prints nothing.

Remediation changed only docs and plan files; no code or test file changed since `775fe0ff7`.

### Remediation 2

Verification attempt 2 (`a51c901d0`): both verifiers FAIL, 3 gaps, all must-fix (`REMEDIATION-2.md`); the lead agreed. Fixed:

- T12: `viewer/test/app-hub-sessions.test.js:349` waits for the lead's first submit (`waitForSubmitted`) before asserting the delivered result text; the failure was `submits` still unset. File alone 42/42.
- T13: `machine/test/service-worktrees.test.js:361` waits (deadline 10 s) for the hub to receive `prompt-cleared`: `checkPrompt` schedules an unawaited `setImmediate` drain that can win the spool, so the test's own `drainSpool('events')` returns before delivery (late, not lost). All assertions unchanged. File alone 40/40; 5 loaded runs pass (`reports/T13.md`).
- T14: `docs/maps/load-sensitive-tests.md:6` cites `test-support/full-run.sh:129-137`; `docs/maps/full-test-runs.md:22` cites `test-support/detached-preload.js:347`; other runner-file citations in both maps checked.
- Sub-lead: shifted citations into the two edited test files in seven `docs/maps/` files to the final tip (each cited line's content at `a51c901d0` matched to its new line).

### Remediation 3

Verification attempt 3 (`e2033e076`): claude PASS, gemini FAIL with one gap (`REMEDIATION-3.md`): the r19-check `multi-repo member change refuses Check before offer` race. T15: the serving hub's `retryQueues` clears `_watchdog_stalled` and saves on a later tick after the lead queue empties, overwriting the test's own `f.hub.save(state)`; the test's shared multi-mode wait (`viewer/test/app-follow-through-r19-check.test.js:33-39`) now also waits for `!_watchdog_stalled`. Assertions unchanged. File alone 15/15; 5 loaded runs 15/15 (worker), 3 loaded runs 15/15 (sub-lead).

### Remediation 4

Verification attempt 4 (`09459398b`): both verifiers PASS. The full run on `2b9986048` was under 75% of every limit:

| Suite | Seconds | Share of limit |
|---|---|---|
| viewer-browser | 2165 | 60% |
| viewer-node | 503 | 56% |
| machine | 642 | 54% |
| test-support | 211 | 35% |

It also showed four failures that are not on the base (`REMEDIATION-4.md`):

- T16 `viewer/test/app-mockups.spec.js:1299`: the fresh reply's timestamp moved from now+60 s to now+200 s, so it sorts after every filler card.
- T17 `viewer/test/app-project-board.spec.js:162-175,207-211,433-438`: the race test waits for its held GET to finish fulfilling, and the load helpers wait on the board's GET response.
- T18 `machine/test/service-archive-and-journal.test.js:1015-1016`: the two concurrently admitted ids are compared as a set. Arrival order is not guaranteed because two workers run at once, `machine/service.js:6375`. The lead ruled on this.
- T19 `viewer/test/browser.spec.js:2158-2275`: one viewer server for every committed graph, switched through the signed `/register` route. Each graph is checked for its rendered hash and nodes. The 120 s timeout is unchanged.

Sub-lead checks:

- T16 Firefox `:1276` and `:1055`: pass on both sizes.
- T17 Firefox whole file: 24 passed.
- T18 whole file: 45/45.
- T19 chromium 18.3 s and firefox 25.7 s.

Map citations shifted in `docs/maps/board-lane-visibility.md`, `graph-verdicts.md` and `owner-name-identifiers-inventory.md`.

The earlier "full run" evidence for `2b9986048` was superseded once these fixes changed code.

### Remediation 5

Verification attempt 5 (`ee9c0c6ad`): both verifiers PASS.

Full run on `964840516` (same code):

| Suite | Seconds | Share of limit |
|---|---|---|
| viewer-browser | 2676 | 74.3% |
| viewer-node | 502 | 56% |
| machine | 648 | 54% |
| test-support | 215 | 36% |

The other sessions on the machine kept its load average at 4-11.

The Node and machine failures were all confirmed on the base. Three Firefox failures were new (`REMEDIATION-5.md`):

- **T17 attempt 2**, `viewer/test/app-project-board.spec.js:433-436`: awaits a `getHeld` promise resolved by the route handler, replacing the 5 s poll.
- **T20**, `viewer/test/app-project-tools.spec.js:1387-1420`: both same-window timing tests run on Playwright's clock. The debounce test steps 100 ms between keys, checks no request 599 ms after the first key, then checks one request at 600 ms.
- **T21** (escalated to xhigh effort), `viewer/test/app-thread-header-menu.spec.js:30-42`: the spec's chat proxy sends `connection: close`. Reproduced cause: reuse of an expired Node keep-alive socket.

Sub-lead runs:

- T17: the test passed in both browsers.
- T20: Firefox x3, with `:1170`, under load average 34.
- T21: Firefox whole file, 98 passed.

Two one-off Firefox failures appeared in workers' whole-file runs while other workers loaded the CPU. Neither has appeared in a full run, and both passed for the sub-lead:

- `app-mockups.spec.js:1055`
- `app-project-tools.spec.js:1170`

Neither was re-run to get a pass; both are listed as risks.

### Remediation 6

Verification attempt 6 (`60da3a0b1`):

- Slot 1 (claude) FAIL with 2 gaps (`REMEDIATION-6.md`).
- Slot 2 (gpt) was stopped unreported when the user put the build on hold. At the lead's ruling it was not re-run.

At the user's rule, both fixes ran on claude (Sonnet, standard). Both are second fix attempts.

- **T20 attempt 3**, `viewer/test/app-project-tools.spec.js:1393,1410`: `page.clock.pauseAt('2100-01-01')` before the first key in both timing tests, so only `runFor` moves page time. The worker showed both tests pass with a real 450 ms wait inserted after each key, in chromium and firefox; the waits were not committed. Whole file: 240 passed. Firefox x5 under CPU load: 10 passed. Sub-lead: timing tests x3 in both browsers, 66 passed.
- **T21 attempt 3**, `viewer/test/helpers/app-threads-world.js:97-107` and `viewer/test/helpers/archive-confirm-fixture.js:27,48`: every `route.fetch` in the shared chat proxies sends `connection: close`. The header-menu spec's local copy, `fetchHeaderChat`, is removed in favour of the shared helper. Worker results:
  - Header-menu spec, both browsers: 196 passed.
  - Firefox x3 under load: 294 passed.
  - All 20 specs using either helper: 1462 passed, 1 skipped.

  Sub-lead: header-menu and archive-handoff specs, both browsers, 197 passed.

### Remediation 7

Verification attempt 7 (`07e041f29`), both slots on claude:

- Slot 1 PASS. With real 450 ms waits inserted after each key, the timing tests passed with the clock frozen and failed without it.
- Slot 2 FAIL with 1 gap (`REMEDIATION-7.md`). In Firefox, the zero-requests check after `runFor(499)` read the Node-side count before an early request reached it. So a request sent before the debounce ended was not caught: a weakened assertion.

This was the third failure on this test. The user chose one more fix.

- **T20 attempt 4**, `viewer/test/app-project-tools.spec.js:1409-1435`:
  - A page init script wraps `fetch` and records the page-clock `Date.now()` for each `/project-tools/windows-status` request.
  - The test now asserts exactly one request, sent at least 600 ms after the first key, in page-clock time.
  - Every earlier assertion is kept.

Proof, with the page debounce temporarily set to 150 ms:

- Worker: the test failed 6 of 6 in both browsers.
- Sub-lead: 4 of 4 failed. Firefox failed on the new check (`>= 600`, received 250). Chromium failed on the kept zero-requests check, which catches it first there.
- The page change was reverted.

Worker's other runs:

- With 450 ms waits inserted: passed.
- Whole file: 240 passed.
- Firefox x5 under CPU load: passed.

### Remediation 8

Verification attempt 8 (`b91fe672e`): both verifiers PASS (claude). Full run on `b842e76ab`, the same code plus plan Log lines:

```text
commit b842e76abfbcfc6b795536e3c7eac2093890312d
suite viewer-browser exit 1 seconds 2194
suite viewer-node exit 1 seconds 489
suite machine exit 1 seconds 635
suite test-support exit 0 seconds 211
suite sensitivity exit 0 seconds 8
suite codex exit 0 seconds 23
suite install exit 0 seconds 116
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 36
```

| Suite | Seconds | Share of limit |
|---|---|---|
| viewer-browser | 2194 | 61% |
| viewer-node | 489 | 54% |
| machine | 635 | 53% |
| test-support | 211 | 35% |
| everything else | | 20% or less |

The load average was 2-6 at the start.

Failures confirmed on the base:

- The viewer-node and machine failures are the same lists as Remediation 5's run.
- Browser: `app-settings.spec.js:781` and `background-settings-surfaces.spec.js:124`.

Two browser failures were new. Neither reproduced on the base 63d567e95 (26 runs each under CPU load), so both were fixed (`REMEDIATION-8.md`):

- **T22**, `viewer/test/app-project-board.spec.js:203-215`. Failure: Chromium `:367`, a phone hold that did not register under load.
  - Fix: `hold()` presses, waits for the page's hold to fire (a `.holding` element appears and then goes, seen by a MutationObserver), then releases. This replaces a fixed real 460 ms against the page's 400 ms timer.
  - Sub-lead: quick manage gestures x3 under CPU load, both browsers, 33 passed.
- **T23**, `viewer/test/app-picture-zoom.spec.js:1080-1083`. Failure: Firefox `:1067`, `world.chat.length` read before the route handler recorded the poll.
  - Fix: the test waits for a chat-poll request sent after `from`, and for its response, before reading the count.
  - Sub-lead: x5 under CPU load, both browsers, 10 passed.

No assertion changed in either fix.

---
slug: prompt-helper-reports
date: 2026-12-26
implemented-by: heavy (gpt-6.2-sol), four workers; sub-lead claude
verified-by:
  - round: 1
    lane: claude (top tier), PASS on 3cc85a05f
    checks: gpt-6.2-sol
---

# Completion Report — A finished helper's report arrives promptly

Written for a hostile reviewer: every claim checkable, no claim without evidence. Line numbers are
those of ab178967b, the last commit that changed anything outside this plan's folder. Test names below are in
`machine/test/native-runner.test.js` (M), `viewer/test/app-durable-lead-delivery.test.js` (H) and
`viewer/test/app-planning-remote-single.test.js` (P).

## Spec coverage

The plan has no Prior Work: every row was built in this run.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Three routes, one owner of "may this enter the open turn" | this run | `viewer/app/turn-input.js:16-60`; called from `viewer/app/sessions.js:2429-2437` | H:4051, H:4214, H:4651; P:507, P:557 |
| 1. User-message rule kept | this run | `viewer/app/turn-input.js:34-41` | H:3934 (existing test, still passing) |
| 2. What counts as a report | this run | `viewer/app/turn-input.js:8-13` | H:4103 |
| 2. `about` set by the creator of each notice | this run | `viewer/app/quiet.js:86,97`; `viewer/app/sessions.js:4172,5244`; hidden from the public queue at `sessions.js:364` | H:4103 |
| 2. Queue order, one at a time, an `id` given on reservation | this run | `viewer/app/turn-input.js:27-29,46`; `viewer/app/lead-input.js:132-141` | H:4077 |
| 3. Never joins a lead; first turn counts; `isSendNowBlocked` dropped for others | this run | `viewer/app/turn-input.js:33-48` | H:4051, H:4301, H:4335 |
| 3. Same-turn acceptance judged by the saved turn and leaves the turn's state alone | this run | `viewer/app/lead-input.js:120-122,643,1035,1113`; `viewer/app/sessions.js:2247-2282` | H:4051, H:4356 (two cases) |
| 3. A different turn is ordinary delivery | this run | same | H:4404 |
| 4. Nudge route, launch and turn checks | this run | `machine/service.js:8669`; `machine/lib/native/lead.js:221-232`; `machine/lib/native/owners.js:215-223`; `machine/lib/native/protocol.js:59-63` | M:4602 |
| 4. Hub sends it; quiet notices skipped; stable key | this run | `viewer/app/turn-input.js:46-60,66-83` | H:4214, H:4285; P:557 |
| 4. Repeated key does not wake again; line read on return, successful results only, cleared at settlement | this run | `machine/lib/native/reply-due.js:5,50-60`; `machine/lib/native/runner.js:297`; `machine/lib/native/tools.js:812` | M:4424, M:4447, M:4463 |
| 5. An accepted report changes no user reminder; flag journalled and hashed | this run | `machine/lib/native/reply-due.js:44-45`; `machine/lib/native/runner.js:207`; `machine/lib/native/protocol.js:68-70,94-95` | M:4179, M:4226 |
| 6. Shell wake and latch | this run | `machine/lib/native/shell.js:45,56-70,125-130`; `machine/lib/native/runner.js:199,297` | M:4372, M:4403 |
| 7. Admission of report steers | this run | `machine/lib/native/lead.js:181-185` | M:4211 |
| 7. Capabilities added by the runner | this run | `machine/lib/native/runner.js:319-320` | M:4624; H:4651 (two cases) |
| 7. 409 from an older machine has no effect | this run | `viewer/app/lead-input.js:899` | H:4730 |
| 8. Turn ended, busy, input pending, permission open | this run | `machine/lib/native/protocol.js:77-92`; `machine/lib/native/lead.js:207-210` | M:4192; H:4685 |
| 8. Codex `-32600` refused, others uncertain | this run | `connectors/codex/native.js:192-193` | M:4476; C2 below |
| 8. Pi failed and late steers | this run | `connectors/pi/native.js:42-52` | M:4558, M:4577, M:4587 |
| 8. Lost reply; uncertain row stays reserved | this run | `viewer/app/lead-input.js:899-930` | H:4424, H:4437; P:594 |
| 8. `recorded: false` and same-id repeat, or a fresh ordinary send | this run | `machine/lib/native/protocol.js:55-56`; `machine/lib/native/lead.js:124-127`; `viewer/app/lead-input.js:124-130` | M:4524; H:4510 (two cases), H:4541; P:612 (two cases) |
| 8. Quiet notice withdrawn mid-send | this run | `viewer/app/quiet.js:438-450`; `viewer/app/lead-input.js:889` | H:4618 (two cases) |
| 8. Mid-turn refusal of a recovery notice | this run | `viewer/app/helper-recovery.js:185-188` | H:4582 |
| 9. Wording in the role files | this run | `protocol/app/cards.md:207,216,259-266`; `protocol/app/sub-lead.md:29-30`; `protocol/app/lead.md:210` | Compared with the Spec's text word for word |
| 9. Wording in tools | this run | `machine/lib/native/tools.js:74-75,750-752`; `machine/lib/native/lead.js:3-5` | Read |
| Docs | this run | `viewer/app/API.md:329-345`; `machine/API.md:44,500-513,528`; `viewer/AGENTS.md:56`; `docs/guide/threads.md:133-135`; `docs/guide/README.md` | Read; 224 moved guide citations compared with the merge base |
| Required proof | this run | `test-support/native-planning.js:85`; P:507-660 | P, 28 of 28; T4's report shows test 1 failing at the steer poll on ac65195b1, and the others failing with their product line broken |

## Deviations from plan

- None from the Spec. Choices it left open are in the PLAN.md Log, one line each.
- `docs/guide/`: some citations were already out of date before this change. The worker re-pointed
  those too, which is why the guide diff is wider than the moved lines alone.

## Routers

`viewer/AGENTS.md` gained the row for `app/turn-input.js`. No other ownership moved.

## Validation evidence

On ab178967b, run by the sub-lead:

```
node --test machine/test/native-runner.test.js                            tests 124  pass 124  fail 0
node --test machine/test/native-providers.test.js                         tests 35   pass 35   fail 0
npm --prefix viewer test -- test/app-durable-lead-delivery.test.js        tests 103  pass 103  fail 0
npm --prefix viewer test -- test/app-planning-remote-single.test.js       tests 28   pass 28   fail 0
```

### Check Once Built

Real provider sessions against a throwaway hub, machine state and repository. The scripts are kept
outside the repository.

| # | Result |
|---|--------|
| C1, Codex 0.180.0 | Passed on 2c4b5f442's product code. One turn throughout. The report was accepted at 47.9 s while the sub-lead waited on a shell job, used by a tool call at 53.9 s, and the job ran to its normal end at about 117 s |
| C1, Claude 2.1.358 | Passed on ab178967b's product code. One turn throughout. The report was accepted at 45.2 s while the sub-lead waited on a shell job, used by a tool call by 48.0 s, and the job ran to its normal end before the turn settled at 127.2 s |
| C2, Codex 0.180.0 | Passed. 30 steers aimed at the end of short turns: 21 joined, 6 stopped by the runner as `stale turn`, 3 refused by Codex (`-32600`). Refused ones went out as ordinary input with a new id. Each report was answered exactly once and every later input was accepted |
| C3, Antigravity 1.6.4 | Passed. Nudge at 61.2 s, waiting line once in the transcript, turn ended at 64.3 s, report once in the next turn |

### Independent check, attempt 1

PASS on 3cc85a05f, no gaps. With joins and nudges switched off in a throwaway copy, the required proof
test failed at the steer poll, as it should. The verifier's checkout had no comparison commit and no
working `bwrap`, so it could not do the following. The sub-lead covered them in the full checkout;
these are the builder side's checks, not independent ones:

- Three `bwrap` tests in `native-runner.test.js` (lines 2103, 2262, 3441) could not start there. They
  passed in the full run below.
- It could not read the diff against main. Sub-lead's check: every changed file outside `docs/` is in a task's
  ownership list, the removed lines are ones this change replaces, and nothing breaks CONTRIBUTING.md
  as it stands at the comparison commit.
- C1's Codex session ran on 2c4b5f442. Outside docs and tests, only the three role files changed after it.
- `app-native-pilot` and `app-comparison-delivery` had no result there. Both suites are in the full run.

### Full run and later checks

Full run on 3cc85a05f, first pass (`summary.txt`, unedited):

```
commit 3cc85a05f2609a8e4a8421b933a53d9107dcff7a
suite viewer-browser exit 0 seconds 760
suite viewer-node exit 1 seconds 327
suite machine exit 1 seconds 259
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 1
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 1
```

One test failed in each of two files. The runner's log cuts off the start of a failing file's output,
so the names come from repeating each file 40 times, ten at once, on 3cc85a05f and on the comparison
commit a09eb0b3c. In each file only one test ever failed, with the same error on both commits:

| Test | Error | 3cc85a05f | a09eb0b3c |
|---|---|---|---|
| `app-quiet.test.js:1190` "replayed result delivery leaves a later stall untouched" | `undefined !== 'new'` | 2 of 40 | 4 of 40 |
| `commands.test.js:301` "cancel kills the process group once and retains truncated partial output" | `ESRCH: no such process, read` | 4 of 40 | 3 of 40 |

The same command again on 3cc85a05f, which reuses recorded passes and repeats what failed
(`summary.txt`, unedited):

```
commit 3cc85a05f2609a8e4a8421b933a53d9107dcff7a
suite viewer-browser exit 0 seconds 0
suite viewer-node exit 0 seconds 16
suite machine exit 0 seconds 15
suite test-support exit 0 seconds 52
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
```

Focused checks on later commits: None. Later commits change only this plan's folder.

## Known gaps / residual risks

- `viewer/test/app-quiet.test.js:1190` ("replayed result delivery leaves a later stall untouched") is
  unreliable under load with or without this change: 22 of 80 runs failed on the old hub code, 21 of
  80 with it. `machine/test/commands.test.js:301` is unreliable in the same way (figures above).
- Four branch-renaming and round-route cases in `machine/test/service.test.js` failed in one wide
  parallel run and passed 177 of 177 alone. They passed in the sub-lead's own wide machine run on
  the merged code (2,262 tests, 2,259 passed, 1 failed). The one failure there was
  `machine/test/screen.test.js:266`, a 5-second limit missed under load. This change does not touch
  that file, and it passed on every completed run alone. Both files passed in the full run.
- A session started before the update keeps the old delivery until it is restarted (Spec 7).

## Remediation rounds

### After the pull request opened: the macOS check (be07c0a40)

The macOS job failed on 89ada1cb3: the clean-up of "repeated report notice keys do not wake again and
new keys do" timed out waiting for the runner to record `stopped`. Stopping a runner signals its shell
jobs. macOS answers EPERM for a job that has exited but is not yet reaped, and `shell.js` and
`runner.js` accepted only ESRCH, so the runner crashed first. The bug predates this branch. Both files
now use `signalGroup` from `machine/lib/commands.js`.

- Forcing EPERM on Linux gave the same timeout on the old code and passes on the new code. This
  imitates macOS; the pull request's macOS job is the real check.
- Independent check (gpt-6.2-sol): PASS on be07c0a40, no gaps.
- Full run on be07c0a40, first pass: every suite exited 0 except `machine` (exit 1), where
  `machine/test/switch-http.test.js` failed. The log cuts off which of its tests failed. This branch
  does not change that file. It passed 3 of 3 alone, and several of its tests also failed on
  a09eb0b3c under load, mostly with EADDRINUSE. The exact failure was not matched to main.
- The same command again on be07c0a40, which reuses recorded passes and repeats what failed: every
  suite exited 0.

### Merging main with the starting-branch feature (5ebd6bba3)

Code merged without conflicts. Conflicts in 14 guide files were almost all `Source:` line references,
remapped by following each referenced line into the merged file.

- Independent check (gpt-6.2-sol) on 5ebd6bba3: FAIL, on two test failures it could not classify. It
  found no problem in the merged behaviour, dropped nothing from either parent, and passed the three
  Spec commands (126, 103 and 28 tests). The lead repeated both failures under load on the comparison
  commit d805f11ea and judged them already on main:

| Test | Error | 5ebd6bba3 | d805f11ea |
|---|---|---|---|
| `app-mockups.spec.js` "comparison treats a missing Mockup as terminal" | `waitForEvent: Test timeout of 30000ms exceeded` | 17 of 60 | 16 of 60 |
| `switch-http.test.js`, a different test each time | `listen EADDRINUSE` | 3 of 60 | 8 of 60 |

  The checker's log cut off which `switch-http` test failed, so that one is matched by file and cause,
  not by name. Its `port()` helper picks a free port, releases it, then listens on it, so another
  process can take the port in between. This branch does not change that file.
- Viewer Node test "multi-repo url change refuses Check before working" (`202 !== 422`):
  the checker reproduced it on both commits.
- Full run on 5ebd6bba3: every suite exited 0. It reuses recorded passes for unchanged inputs.

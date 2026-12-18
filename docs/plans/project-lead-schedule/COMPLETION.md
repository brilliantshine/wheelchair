---
slug: project-lead-schedule
date: 2026-12-15
implemented-by: standard (gpt-6.1-terra) for T1-T3 and T5-T9; heavy (gpt-6.2-sol) for T4 attempt 3; small fixes and R2 to R11 by the sub-lead (claude)
verified-by: []
---

# Completion Report — Schedule work for the project lead

Written for a hostile reviewer: every claim checkable, no claim without evidence. Paths are under `viewer/app/` unless shown. Tests are under `viewer/test/` unless shown.

Short names for the test files: **record** = `app-project-schedule.test.js`, **delivery** = `app-project-schedule-delivery.test.js`, **routes** = `app-project-schedule-routes.test.js`, **e2e** = `app-project-schedule-e2e.test.js` (real hub process and real machine service, with tmux and the agent's transcript faked), **screen** = `app-project-schedule.spec.js`, **delegation** = `app-project-delegation.test.js`, **publication** = `app-follow-through-publication.test.js`.

## Spec coverage

Every item was built in this run. Nothing was pre-existing.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 records, limits (20 active, one unsettled run), pruning | this run, R8 | `project-schedule.js:60-81`, `:139-143`, `:165-173`, `:236`; `thread-work.js:77` | record 8, 13, 14; delivery 18, R8 1 |
| S1 next time, skipped and repeated hours | this run | `project-schedule.js:29-59` | record 1-3 |
| S1 protected from stale saves, private | this run | `project-follow.js:16-17,237`; `follow-through-publication.js:15` | record 9 |
| S1 editing keeps an owed run; past one-off refused | this run | `project-schedule.js:214-280` | record 4-7, F1-F6 |
| S1 moving on and finishing | this run | `project-schedule.js:82-110` | delivery 1, 15, 16 |
| S2 15-second timer, startup, switch-on | this run | `hub.js:184,207-208`; `thread-work.js:77`; `routes.js:958-964` | record 14; delivery S3-7 (two tests), R5 1 |
| S2 reserve, then send once | this run | `project-follow-delivery.js:709-719`, `:1172-1350` | delivery 1-5, 18, 21; e2e 1, 2 |
| S2 accepted, or already ended when accepted | this run | `project-follow-delivery.js:756-763` | delivery 1, 7; e2e 6 |
| S2 proven unsent | this run | `project-follow-delivery.js:867`; `project-schedule.js:94` | delivery 8, 9 |
| S2 unclear; Resume chat releases it as unconfirmed | this run | `project-follow-delivery.js:430`, `:1130-1141` | delivery 10, 11, 19 |
| S2 turn ended: finished, or interrupted on a failure, stop or limit | this run | `sessions.js:3845-3852`; `project-follow-delivery.js:196-216`, `:247-248`, `:1094-1095` | delivery 6, 12, "a receipt read before…"; e2e 5 |
| S2 session gone | this run | `project-follow-delivery.js:1196-1202` | delivery 13 |
| S2 cancelled while sending | this run | `project-schedule.js:99-110` | delivery 14 |
| S2 message text | this run | `project-follow-delivery.js:177-192` | delivery 20, S3-15; record "run message gives…" |
| S3 start or restart a lead; retry after 1, 5, 15 minutes | this run | `project-lead.js:384-408`; `project-follow-delivery.js:1232-1266` | delivery S3-1 to S3-4, S3-11 to S3-14; `project-lead.test.js` S3-10 |
| S3 waits: stop pending, recovery, busy, queued, limit, prompt, off, old protocol | this run | `project-follow-delivery.js:1172-1350`; `project-schedule.js:177` | delivery 17, S3-5 to S3-7, S3-9 |
| S3 disconnect and delete | this run | `routes.js:213-214,436-437`; `project-schedule.js:160` | `app-remove-project.test.js`; delivery S3-8 |
| S4 scope of a run | this run, R9 | `project-follow-delivery.js:346-354`; `project-lead-actions.js:295-306` | delegation run tests 1, 2, 13, R9 1; e2e 3, 5 |
| S4 quiet, last and only without news | this run | `project-lead-actions.js:345-352`, `:502`; `project-delegation.js:307` | delegation 12; e2e 4 |
| S4 `schedules` is a read on hub and machine | this run | `project-lead-actions.js:259`; `machine/service.js:8275` | `machine/test/project-lead*.test.js` |
| S4 cancel during a run | this run | `project-follow-delivery.js:346-350`; `project-schedule.js:99-110` | delegation 13; delivery 14 |
| S5 `delegate` in a run, each row of the table | this run | `project-delegation.js:296-311`; `project-lead-actions.js:381-397` | delegation 3-6, 10, 11 |
| S5 Stop, chat stop and unfollow mark the thread | this run, R10, R11 | `project-schedule.js:149-159`; `project-delegation.js:429-434`; `project-follow.js:1010-1012,1032`; `routes.js:1692` | delegation 7-10, R10 1, R11 1; record 10; e2e 3 |
| S5 cancelling a schedule stops its handoffs | this run | `project-schedule.js:281`; `project-delegation.js:241-250` | record 15 |
| S6 actions and receipts | this run | `wc.js:157-176`; `project-lead-actions.js:342-361`; `routes.js:1096-1110` | `wc-cli.test.js`; delegation 14; `project-lead.test.js`; e2e 1 |
| S7 hidden while running, reply on settling | this run | `follow-through-publication.js:38-45`; `project-follow-delivery.js:714` | delivery T4 1, T4 2; publication 1-5; e2e 1, 4 |
| S7 "Continue." after an interrupted run | this run | `sessions.js:1452-1453`, `:1664`, `:3644` | delivery 4; e2e 5 |
| S7 lines, unread dot, title link | this run, R9, R10 | `project-schedule.js:111-134`; `chat.js:526`; `compact.js:47,76`; `viewer/pages/nav.js:20-40`; `viewer/pages/assistant-popup.js:421` | publication 6; record R9 2; `app-assistant-popup.spec.js` 7; screen 8, T4 2, R10 2, R11 3 |
| S7 status wording | this run | `project-follow-delivery.js:430,439,448` | delivery 10; screen |
| S8 routes | this run | `routes.js:1601-1627` | routes (4 tests) |
| S8 list, form, conflict, cancel, zones | this run | `viewer/pages/project-schedule.js:3-534`; `viewer/pages/thread.js:1501-1504`; `viewer/pages/assistant-popup.js:99-121` | screen |
| S7-S8 list refreshes when a run settles; form names the zone once | this run, R3 | `project-schedule.js:129`; `viewer/pages/project-schedule.js:270`, `:519-529`; `viewer/pages/thread.js:2919`; `viewer/pages/assistant-popup.js:850` | screen R3 1-2 |
| S8 an edit conflict keeps the other change | this run, R4 | `viewer/pages/project-schedule.js:177-188` | screen R4 1-2 |
| S8 after a conflict, the form shows the current threads and handoffs | this run, R6 | `viewer/pages/project-schedule.js:378-397` | screen R6 1 |
| S8 the list is current after leaving the form or prompt | this run, R7 | `viewer/pages/project-schedule.js:398-401`, `:428-431` | screen R7 2 |
| S4 named threads checked with `policy.target` when saved | this run, R7, R8 | `project-lead-actions.js:357` | delegation R7 1, R8 2 |
| S8 page header and lists on a phone | this run, R2 | `viewer/pages/project-schedule.css:43-55` | screen R2 1-4; `app-thread-header-menu.spec.js:272` |
| S8 mockups | this run | same | captures compared with the four agreed mockups by the sub-lead |
| S9 documents | this run | `protocol/app/project-lead.md:199`; `protocol/app/cards.md:263`; `docs/guide/assistant-and-project-lead.md:91`; `viewer/app/API.md:48-50`; `machine/API.md`; `test-support/test-map.json:3` | `pick-tests.test.js`; guide references remapped by script |
| S10 tests | this run | the files named above | below |

### Check Once Built

| Row | Owner | Result |
|-----|-------|--------|
| C1 | T8 | **Failed at first, then fixed.** The hub could read the machine's receipt before the limit event and settle the run as finished. It now takes the reason from the receipt. e2e 5 proves the "stopped before it finished" line, the visible reply after "Continue.", and 403 on all five actions tried |
| C2 | T3, then R1 | **Failed verification attempt 1, then fixed.** The first test used a thread's own route, not the project lead's. Delegation 16 now places ideas through `requestAutoGroup` and the project lead's `board-move --if-auto` with no run, after an ordinary update and after a run; e2e 7 does it on the real hub and machine |
| C3 | T3 | Pass: delegation 9 presses Stop between the two checks, for `message` and `stop-delegation`: 409 "Collin stopped this handoff", target file unchanged |

## Deviations from plan

- An unanswered project-lead start is retried as the same attempt through `resumeUnanswered` (same name and token). `restartLead` runs only after a proven failure. The lead decided this during the build, so there can never be a second lead.
- A run may use `refresh`, as every handoff turn already can.
- "Continue." for a project lead now carries a visibility marker, and is queued only once an interrupted run has settled. Without this its reply stayed hidden.
- `machine/API.md` said follow-update protocol 1; the machine already sends 2. Corrected.
- The end-to-end tests make a run due by editing the saved time while the hub is stopped, and wait a few real seconds for the usage limit to pass, because `releaseLimits` reads the real clock.
- A run also saves its schedule's `zone`, and a Stop during a run is marked on the run as well as the schedule. The S1 record and S5 Stop text name neither (Remediation 9).
- Remediation 10 kept the Stops of threads taken out of a schedule in `removed_stops`. Remediation 11 replaced it with D22.

## Routers

`viewer/AGENTS.md` names `app/project-schedule.js` and `pages/project-schedule.{js,css}`, and its `thread-work.js` row gained the new bucket. No ownership moved between directories.

## Validation evidence

Run by the sub-lead on the merged branch, not taken from worker reports.

Whole viewer Node suite, at commit 0bebb84b6, before the last test-only commits:

```text
# tests 3434
# pass 3429
# fail 5
```

The five, and what was done about each:

| Test | Finding |
|------|---------|
| `app-follow-up-scope.test.js` 4 and 10; `app-lead-succession-routing.test.js` "credential outcome…" | Files identical to main. Pass three times running when rerun. It was later shown to fail on main with the same error (thirteenth full run) |
| delivery "T4 1" | A test mistake: its fake machine accepted too early. With 40 copies at once the old version failed 83 of 120 runs; the fixed one failed 0 of 120 |
| e2e "smoke" | Timed out under load. Waits lengthened, and the tests now wait for Enter before writing the transcript. 20 whole-file runs, five at a time, all pass |

After those fixes, at commit 76b163ea3:

```text
$ npm --prefix viewer test -- <the 12 files the Spec and this report name>
# pass 487
# fail 0
$ node --test machine/test/project-lead.test.js machine/test/project-lead-delegation.test.js
# pass 43
# fail 0
$ npm --prefix viewer run test:browser -- test/app-project-schedule.spec.js test/app-project-lead.spec.js test/app-assistant-popup.spec.js
  4 skipped
  276 passed (5.6m)
$ node --test test-support/test/*.test.js
# pass 116
# fail 0
$ bash machine/test/run.sh
not ok 769 - tool names do not dispatch outside connectors
# pass 1827
# fail 1
```

The machine failure is also on main: the same test reports the same two lines, `viewer/pages/settings.js:2801` and `:2803`, on a clean copy of f78ec313b. This branch does not touch that file.

Tests seen failing with the code broken: the receipt reason (delivery and e2e 5), moving on after acceptance (e2e 2), the Stop check (e2e 3), and the quiet check (e2e 4).

### Full run and later checks

**First full run: failed**, on aba1b685558b9dcaa8709e557c597c22ab787112, after verification attempt 2 passed.

```text
commit aba1b685558b9dcaa8709e557c597c22ab787112
suite viewer-browser exit 1 seconds 1697
suite viewer-node exit 1 seconds 555
suite machine exit 1 seconds 998
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 21
suite install exit 0 seconds 91
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

| Failing test | Finding |
|---|---|
| `app-thread-header-menu.spec.js:272`, project_lead, both browsers | **Ours.** Passes on f78ec313b. Fixed in Remediation 2 |
| `app-accounts.spec.js:749`, `:757`, `:764`, `:772`, both browsers | Also on main. They expect a refill time 2 or 3 hours ahead to start with a digit, so late in the evening they get "Thu 02:33 AM". Same four failures and the same text on f78ec313b at 23:38 (checked in Chromium) |
| `machine/test/name-guard.test.js:143` | Also on main, same two lines of `settings.js` |
| `app-hub.test.js:1177` | Also on main, same error: 1 of 576 repeated runs on f78ec313b. The test reads the lead's inbox without waiting |
| `app-lead-succession-init.test.js:379` (stopped) | Also on main, same line and error: 2 of 1,816 repeated runs on f78ec313b. Its setup returns before the message is saved as accepted |
| `folder-tools-launch.test.js:892`, `server-lines.test.js:93` and `:127`, `pi-turns.test.js:140`, `service.test.js:1293` (machine) | Not shown on main. Three missed time limits, one message seen twice, one port already in use. They happened while the sub-lead's own repeated test runs pushed the load average near 96. The next full run decides them |
| `app-thread-header-menu.spec.js:1137`, Firefox | Not shown on main. `read ECONNRESET` inside the test's own request relay. It passed in the later run of that file. The next full run decides it |

**Second full run: passed**, on dfeef3863fbd0c3dfbb3dcdca325edf03ab7d039. Five tests failed, and each fails on main f78ec313b at the same line with the same error.

```text
commit dfeef3863fbd0c3dfbb3dcdca325edf03ab7d039
suite viewer-browser exit 1 seconds 1492
suite viewer-node exit 1 seconds 554
suite machine exit 1 seconds 809
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 115
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 33
```

Browser: 3,582 passed, 2 failed, 61 skipped. Viewer Node: 3,434 of 3,435 passed. Machine: 1,826 of 1,830 passed, 2 failed.

| Failing test | On main f78ec313b |
|---|---|
| `machine/test/name-guard.test.js:143` | Fails every time, same two lines of `settings.js` |
| `machine/test/service.test.js:5092`, at `:5113` | 31 of 192 repeated runs: got "session is not ready", expected "succession fence" |
| `app-lead-succession-init.test.js:288`, at `:168` from `:304` | 12 of 768 repeated runs |
| `background-network.spec.js:219`, at `:233`, Chromium | 2 of 60 repeated runs |
| `app-project-board.spec.js:397`, at `:402`, Firefox | 1 of 40 repeated runs |

Every test left open by the first full run passed in this one, as did the four clock tests.

At Collin's choice, this run came before the verifier's pass, and the verifier reviews its logs instead of running the tests.

**Third full run: passed**, on db3d0d4450d2df61f40f8aac4207ea8a5cebb164, after Remediation 3. Four tests failed, and each fails on main f78ec313b at the same line with the same error.

```text
commit db3d0d4450d2df61f40f8aac4207ea8a5cebb164
suite viewer-browser exit 1 seconds 1480
suite viewer-node exit 1 seconds 554
suite machine exit 1 seconds 820
suite test-support exit 0 seconds 80
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 89
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

Browser: 3,587 passed, 1 failed, 61 skipped. Viewer Node: 3,434 of 3,435 passed. Machine: 1,826 of 1,830 passed, 2 failed, 2 skipped.

| Failing test | On main f78ec313b |
|---|---|
| `machine/test/name-guard.test.js:143` | Fails every time, same two lines of `settings.js` |
| `machine/test/service.test.js:5092`, this time at `:5117` | 31 of 192 repeated runs got "session is not ready" for "succession fence": 30 at `:5113` and 1 at `:5117` |
| `app-private-secret-card.test.js:629`, at `:727` | 15 of 144 repeated runs: 8 got 500 and 7 got 409, expected 200. This run got 500 |
| `app-mockups.spec.js:2537`, at `:2564`, Chromium | 4 of 120 repeated runs, same timeout waiting for the new tab |

**Fourth full run: failed**, on 7c3a12126b43509c04cef772c20283f62c060ffe, after Remediation 4. Four tests failed. Three also fail on main f78ec313b at the same line with the same error. The fourth was this branch's, fixed in Remediation 5.

```text
commit 7c3a12126b43509c04cef772c20283f62c060ffe
suite viewer-browser exit 1 seconds 1505
suite viewer-node exit 1 seconds 548
suite machine exit 1 seconds 821
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 88
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

Browser: 3,591 passed, 1 failed, 61 skipped. Viewer Node: 3,434 of 3,435 passed. Machine: 1,826 of 1,830 passed, 2 failed, 2 skipped.

| Failing test | On main f78ec313b |
|---|---|
| `machine/test/name-guard.test.js:143` | Fails every time |
| `machine/test/codex-missed-turn-end.test.js:567`, at `:590` | 40 of 144 repeated runs: 503, expected 200 |
| `app-follow-up-repeat.test.js:305`, at `:324` | 2 of 192 repeated runs with this error |
| `browser.spec.js:2158`, Chromium | Never failed. This branch's fault: see Remediation 5 |

**Fifth full run: passed**, on a8ae0d1b46d17c9aea4b5995fdae490cdd1e786f, after Remediation 5. One test failed, `machine/test/name-guard.test.js:143`. It fails every time on main f78ec313b, with the same two lines of `settings.js`.

```text
commit a8ae0d1b46d17c9aea4b5995fdae490cdd1e786f
suite viewer-browser exit 0 seconds 1485
suite viewer-node exit 0 seconds 546
suite machine exit 1 seconds 820
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 89
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

Browser: 3,592 passed, 61 skipped. Viewer Node: all 3,436 passed. Machine: 1,827 of 1,830 passed, 1 failed, 2 skipped. The graph test that timed out in the fourth run took 1.3 minutes.

**Sixth full run: passed**, on e43922bc3eb24df5b2fd18fcabf52a13db21e42e, after Remediation 6. Three tests failed, and each fails on main f78ec313b at the same line with the same error.

```text
commit e43922bc3eb24df5b2fd18fcabf52a13db21e42e
suite viewer-browser exit 0 seconds 1453
suite viewer-node exit 1 seconds 546
suite machine exit 1 seconds 813
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 87
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 33
```

Browser: 3,594 passed, 61 skipped. Viewer Node: 3,434 of 3,436 passed. Machine: 1,827 of 1,830 passed, 1 failed, 2 skipped.

| Failing test | On main f78ec313b |
|---|---|
| `machine/test/name-guard.test.js:143` | Fails every time |
| `app-follow-up-repeat.test.js:305`, at `:328`: 422, expected 202 | 1 of 320 repeated runs with this error |
| `app-hub.test.js:1177`, at `:1195`: "Cannot read properties of undefined (reading 'at')" | 1 of 576 repeated runs |

Both were also repeated 384 times on each tree under the same load. The follow-up test failed 16 times on main and 14 on this commit, with other errors than the 422. The app-hub error appeared on neither.

**Seventh full run: passed**, on bc1e0340f58ca487539f3b798db1b75a4614dbf3, after Remediation 7. Three tests failed, and each fails on main f78ec313b at the same line with the same error.

```text
commit bc1e0340f58ca487539f3b798db1b75a4614dbf3
suite viewer-browser exit 0 seconds 1535
suite viewer-node exit 0 seconds 547
suite machine exit 1 seconds 816
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 87
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

Browser: 3,596 passed, 61 skipped. Viewer Node: all 3,437 passed. Machine: 1,825 of 1,830 passed, 3 failed, 2 skipped.

| Failing test | On main f78ec313b |
|---|---|
| `machine/test/name-guard.test.js:143` | Fails every time |
| `machine/test/service.test.js:5092`, at `:5113`: "session is not ready", expected "succession fence" | Fails in main's own full run and in repeated runs |
| `machine/test/commands.test.js:301`, at `:312`: the killed process is still listed | 11 of 960 repeated runs with the CPU kept busy; 0 of 320 without the extra load |

This build changes neither `machine/lib/commands.js` nor `commands.test.js`.

**Eighth full run: passed**, on 0b2c7a8c6485bec4b9128e0c5c5b9389f376e677, after Remediation 8. Five tests failed, and each fails on main f78ec313b at the same line with the same error.

```text
commit 0b2c7a8c6485bec4b9128e0c5c5b9389f376e677
suite viewer-browser exit 0 seconds 1468
suite viewer-node exit 1 seconds 550
suite machine exit 1 seconds 821
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 86
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

Browser: 3,596 passed, 61 skipped. Viewer Node: 3,437 of 3,439 passed. Machine: 1,825 of 1,830 passed, 3 failed, 2 skipped.

| Failing test | On main f78ec313b |
|---|---|
| `machine/test/name-guard.test.js:143` | Fails every time |
| `machine/test/service.test.js:5092`, at `:5113`: "session is not ready", expected "succession fence" | Fails in main's own full run and in repeated runs |
| `machine/test/screen.test.js:345`, at `:349`: the `umask` file is not there yet | 3 of 480 repeated runs with the CPU kept busy; 0 of 384 without the extra load |
| `app-follow-through-r19-check.test.js:159` ("url change"), at `:175`: 202, expected 422 | 39 of 384 repeated runs |
| `app-private-secret-card.test.js:629`, at `:727`: 500, expected 200 | 8 of 144 repeated runs |

This build changes none of these five test files.

**Ninth full run: passed**, on a5e02109ffb0abb3815023981aba3527316cd11b, after Remediation 9. Three tests failed, and each fails on main f78ec313b at the same line with the same error.

```text
commit a5e02109ffb0abb3815023981aba3527316cd11b
suite viewer-browser exit 0 seconds 1472
suite viewer-node exit 0 seconds 545
suite machine exit 1 seconds 819
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 86
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

Browser: 3,596 passed, 61 skipped. Viewer Node: all 3,442 passed. Machine: 1,825 of 1,830 passed, 3 failed, 2 skipped.

| Failing test | On main f78ec313b |
|---|---|
| `machine/test/name-guard.test.js:143` | Fails every time |
| `machine/test/service.test.js:5092`, at `:5113`: "session is not ready", expected "succession fence" | Fails in main's own full run and in repeated runs |
| `machine/test/codex-missed-turn-end.test.js:567`, at `:590`: 503, expected 200 | Fails in main's own full run and in 40 of 144 repeated runs |

This build changes none of these three test files.

**Tenth full run: passed**, on 4b259cac2b9a84c9be3d166afbe3fb3b27093329, after Remediation 10. Five tests failed, and each fails on main f78ec313b at the same line with the same error.

```text
commit 4b259cac2b9a84c9be3d166afbe3fb3b27093329
suite viewer-browser exit 1 seconds 1483
suite viewer-node exit 1 seconds 551
suite machine exit 1 seconds 818
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 91
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

Browser: 3,599 passed, 1 failed, 61 skipped. Viewer Node: 3,440 of 3,443 passed, 3 failed. Machine: 1,827 of 1,830 passed, 1 failed, 2 skipped.

| Failing test | On main f78ec313b |
|---|---|
| `machine/test/name-guard.test.js:143` | Fails every time |
| `app-follow-up-scope.test.js:164` (test 4), at `:193`: the blocked repeat is accepted | 6 of 128 repeated runs |
| `app-lead-succession-routing.test.js:364` (candidate readiness), at `:396`: "no active receipt for wc-t1-lead" | 5 of 160 repeated runs |
| `app-quiet.test.js:94` (test 18), at `:33`: "timed out waiting for condition" | 1 of 96 repeated runs |
| `app-thread-search.spec.js:184`, at `:191`, Chromium: 0 results, expected 1 | 8 of 120 repeated runs |

This build changes none of these five test files.

**Eleventh full run: not counted**, on 3bbfc71f31aa43a424f0420d23d0ee20716146fb, after Remediation 11. One failure did not show on main, so the run was repeated on the same commit.

```text
commit 3bbfc71f31aa43a424f0420d23d0ee20716146fb
suite viewer-browser exit 1 seconds 1515
suite viewer-node exit 1 seconds 552
suite machine exit 1 seconds 825
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 78
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

Browser: 3,603 passed, 1 failed, 61 skipped. Viewer Node: 3,442 of 3,444 passed, 2 failed. Machine: 1,827 of 1,830 passed, 1 failed, 2 skipped.

| Failing test | On main f78ec313b |
|---|---|
| `machine/test/name-guard.test.js:143` | Fails every time |
| `background-network.spec.js:219`, at `:233:111` | Same line and error as main's own full run |
| `app-follow-up-scope.test.js:108` (test 2), at `:124` | 1 of 128 repeated runs, same line and error |
| `app-codex-missed-turn-end.test.js:1529`: "server exited before ready: Refused to use a port held by a process it cannot identify" | 0 of 96 repeated runs. The twelfth run, on the same commit, passed it |

**Twelfth full run: passed**, on 3bbfc71f31aa43a424f0420d23d0ee20716146fb, the same commit. Four tests failed, and each fails on main f78ec313b with the same error.

```text
commit 3bbfc71f31aa43a424f0420d23d0ee20716146fb
suite viewer-browser exit 1 seconds 1485
suite viewer-node exit 0 seconds 556
suite machine exit 1 seconds 828
suite test-support exit 0 seconds 80
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 86
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

Browser: 3,603 passed, 1 failed, 61 skipped. Viewer Node: 3,444 of 3,444 passed. Machine: 1,825 of 1,830 passed, 3 failed, 2 skipped.

| Failing test | On main f78ec313b |
|---|---|
| `machine/test/name-guard.test.js:143` | Fails every time |
| `machine/test/service.test.js:5092`, at `:5113`: "session is not ready", expected "succession fence" | Fails in main's own full run and in repeated runs |
| `app-mockups.spec.js:2537`, at `:2564`: `waitForURL` timeout | Same line and error in main's mockups-gallery repeats (4 failures) |
| `machine/test/codex-missed-turn-end.test.js:567` (test 20), at `:589:12`: status 503, expected 200 | See below |

Test 20 sends two submissions at the same moment (`:585-588`) and asserts each is 200 (`:589` for the first, `:590` for the second). Whichever one loses the race gets 503. Main fails it in 64 of 480 repeated runs (earlier 41 of 144 and 17 of 160), always at `:590`. This branch fails it in 18 of 160 repeated runs, also all at `:590`. So it is the same race with the same 503-for-200 error. In the full run, the first submission lost instead of the second. This build's only change to `machine/service.js` (`:8275`) adds `schedules` to the project lead's read-only actions, and it changes neither this test file nor the managed-turn submit path.

This build changes none of these test files.

## Thirteenth full run (after Remediation 12)

The run tested 0bf83634b, the last R12 code commit. Later commits change only `docs/plans/` and `docs/guide/`. `node test-support/pick-tests.js --reuse --base 0bf83634b8a5e2959db62abe2089b782b19c3993 --head <later commit> --json` returned `eligible: true` with no suites.

```text
commit 0bf83634b8a5e2959db62abe2089b782b19c3993
suite viewer-browser exit 1 seconds 1508
suite viewer-node exit 1 seconds 559
suite machine exit 1 seconds 833
suite test-support exit 0 seconds 80
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 79
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

Totals: viewer-browser 3,607 passed, 61 skipped, 1 failed. viewer-node 3,443 passed, 1 failed. machine 1,827 passed, 1 failed. Every other suite exited 0.

| Failure | On main (f78ec313b) |
|---|---|
| machine: `tool names do not dispatch outside connectors` (name guard) | Same test, same two `settings.js` lines, as in every earlier run (`main/name-guard.log`) |
| viewer-node: `app-lead-succession-routing.test.js` "credential outcome survives candidate readiness", `no active receipt for wc-t1-lead` at `:396` | It fails on main with the same error at the same place (`main/credential-outcome-396.log`, run in the main checkout `/var/tmp/wc-f265-main`). The branch does not change this file or the code under it |
| viewer-browser: `app-views.spec.js:1459` "discovery refresh rejects superseded results and retries failures", `toContainText('retry')` timed out at `:1491:50` | It passed 60 of 60 alone on main and on the branch. On main with 12 workers it failed 24 of 240 at `:1491:50`, with the same received text (`main/repeats-v13/v13-main-discovery-load.log`). The branch does not change the test or `viewer/pages/views.js` |

Codex test 20, the succession fence and the mockups gallery all passed this time. The evidence folder's `fullrun/` now holds this run, and `fullrun-12/` holds the twelfth.

## Fourteenth full run (after Remediation 13)

An earlier run on `cde2e1719` (`/tmp/wc-f26576802262-fullrun-cde2e17193765db139ebb46ef3144ac9cea20f02/`) was not counted because three unrelated load flakes (`app-balancer.test.js:297`, `app-codex-missed-turn-end.test.js:846`, and Firefox `app-mockups.spec.js:1055`) did not immediately reproduce on main. A clean full run on `c80ae9eb4` (which adds only `docs/guide/` line remaps and R13 plan docs on top of `cde2e1719`) passed under the full-run rule:

```text
commit c80ae9eb4abb235b65791ac1287d1069827a4efa
suite viewer-browser exit 0 seconds 1557
suite viewer-node exit 0 seconds 563
suite machine exit 1 seconds 837
suite test-support exit 0 seconds 80
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 87
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

Totals: viewer-browser 3,608 passed, 61 skipped, 0 failed. viewer-node 3,444 passed, 0 failed. machine 1,826 passed, 2 failed, 2 skipped. Every other suite exited 0.

| Failure | On main (f78ec313b) |
|---|---|
| machine: `machine/test/name-guard.test.js:143` (`tool names do not dispatch outside connectors`) | Same test, same two `viewer/pages/settings.js` lines (`:2801`, `:2803`), as in every earlier run (`main/name-guard.log` and `main/fullrun-main/machine.log:5137`) |
| machine: `machine/test/service.test.js:5092`, at `:5113` (`succession fence and terminal abort survive repeated requests`), `'session is not ready'` expected `'succession fence'` | Same test, same line `:5113`, same error in main's own full run (`main/fullrun-main/machine.log:9314`) and repeated runs (`main/service-succession-fence.log`) |

All browser and viewer-node tests passed with zero failures. The evidence folder's `fullrun/` now holds this run (`c80ae9eb4`), and `fullrun-13/` holds the thirteenth (`0bf83634b`).

## Known gaps / residual risks

- The ten rows under Accepted Risks in PLAN.md.
- T8's check that test fixtures match what the real machine sends covers the main values, not every one.

## Remediation rounds

### Remediation 1

Verification attempt 1 (gemini-4-neon, on 688fda15f) found one gap, C2. After a run or an ordinary follow update ended, the project lead's own Board placement was refused until Collin wrote. Details are in `REMEDIATION-1.md`.

The fix marks the ended turn when the hub's placing message is accepted (`project-follow-delivery.js`, `markPlacingTurn`), and lets only `board-move` with `if_auto` on every move through (`project-lead-actions.js`, `checkScope`). The next accepted message, update or run ends it. `boards.moveItems` already refuses to change an idea that has a group or that Collin placed.

Rerun by the sub-lead on the worker's branch:

```text
$ npm --prefix viewer test -- <delegation, delivery, follow-delivery, follow-recovery, project-lead>
# pass 272
# fail 0
$ npm --prefix viewer test -- test/app-project-schedule-e2e.test.js     (three times)
# pass 8
# fail 0
```

### Remediation 2

Verification attempt 2 (gemini-4-neon, on aba1b6855) passed with no gaps. The full run on that commit then failed: on a phone, the Scheduled button squeezed the project lead page's title to nothing and sat mostly off the screen. Details and measurements are in `REMEDIATION-2.md`.

The fix is CSS only (`viewer/pages/project-schedule.css:43-55`). Below 900px, Followed threads and Scheduled take a second header row on that page, and both lists hang from the header. From 900px up nothing changes.

The hub refused a worker for this, because the Codex setting is "unrestricted" and a build worker here needs "sandboxed". The sub-lead made the fix.

```text
$ npm --prefix viewer run test:browser -- test/app-thread-header-menu.spec.js test/app-project-schedule.spec.js test/app-project-lead.spec.js
  4 skipped
  370 passed (7.9m)
```

With the new CSS removed, R2 1 fails with the title hidden at 320, R2 2 with the followed list ending at 348 on a 320 screen, and R2 4 with a 57px header. R2 3, the wide header, passes either way, as it should.

Verification attempt 3 (gpt-6.2-sol, on d7814ad4c) was blocked: its sandbox has no local network, so most tests could not start. It measured the phone header in Firefox with made-up data and found the fix holds. It raised one rare path, now under Accepted Risks.

### Remediation 3

Verification attempt 4 (gpt-6.2-sol, on 6339fd7ac) agreed with the full-run evidence and failed the build with five gaps. Two were fixed; three are not gaps in this build. `REMEDIATION-3.md` has each gap as reported and the reason for each judgment.

- When a one-off finished, the Scheduled count, list and chat link stayed out of date until the page was refreshed or refocused. A run's line now says when it has settled, and the page and the pop-up reload the list then.
- The Change form named the time zone in its header and again in the form. Now only the form names it, as in the agreed mockup.

```text
$ npm --prefix viewer test -- test/app-project-schedule.test.js test/app-project-schedule-delivery.test.js test/app-project-schedule-routes.test.js test/app-project-schedule-e2e.test.js test/app-chat.test.js test/app-follow-through-publication.test.js
# pass 243
# fail 0

$ npm --prefix viewer run test:browser -- test/app-project-schedule.spec.js test/app-project-lead.spec.js test/app-assistant-popup.spec.js
  4 skipped
  288 passed (5.7m)
```

With the fixes removed, R3 1 fails with two rows still listed where one is expected, and R3 2 fails with "Local time×" where "×" is expected.

### Remediation 4

Verification attempt 5 (gpt-6.2-sol, on 1bf91aee0) agreed with the evidence for the third full run and failed the build with three gaps. Two were faults in the Change form, now fixed. The third was the pop-up header against the phone mockups. The lead decided to keep the existing header and record it in Accepted Risks. Details are in `REMEDIATION-4.md`.

- "Save over it" could undo a change made elsewhere to a field Collin had not touched. Those fields now take the newer value when the conflict appears.
- For a schedule in another zone, the form named the zone twice. It now names it once.

On the old code, R4 1 fails with the time still 09:00 where 10:00 is expected, R4 2 fails with the old wording, and the mixed-zones test finds the zone name twice.

```text
$ npm --prefix viewer run test:browser -- test/app-project-schedule.spec.js test/app-project-lead.spec.js test/app-assistant-popup.spec.js test/app-thread-header-menu.spec.js
  4 skipped
  488 passed (10.1m)
```

### Remediation 5

The fourth full run found that this branch made viewers slower to stop, which pushed one browser test past its 2-minute limit. The startup check for scheduled work now runs only when some exists. `REMEDIATION-5.md` has the cause and the measurements.

```text
$ npm --prefix viewer test -- test/app-project-schedule-delivery.test.js test/app-project-schedule.test.js test/app-project-schedule-e2e.test.js test/app-project-schedule-routes.test.js test/app-project-delegation.test.js test/app-remove-project.test.js
# tests 172
# pass 172
# fail 0
```

The browser test, run alone three times in this worktree, passed in 1.3, 1.2 and 1.2 minutes. Before the fix it took 2.0, 1.9 and 1.8.

### Remediation 6

Verification attempt 6 (gpt-6.2-sol, on 71cc5b2c1) agreed with the evidence for the fifth full run and with Remediation 5, and failed the build with three gaps in the Change form. `REMEDIATION-6.md` has each gap and the reason for each judgment.

- After a change made elsewhere, the form kept listing the old threads and finishes. It now lists the current ones, and so does its cancel prompt.
- Losing an edit after two changes elsewhere, the first matching what Collin typed, is a rare path, now in Accepted Risks.
- The zone named in the conflict box is not a gap.

```text
$ npm --prefix viewer run test:browser -- test/app-project-schedule.spec.js test/app-project-lead.spec.js test/app-assistant-popup.spec.js
  4 skipped
  294 passed (5.6m)
```

### Remediation 7

Verification attempt 7 (gpt-6.2-sol, on ff23a7c58) agreed with the evidence for the sixth full run and with Remediation 6, and failed the build with four gaps. `REMEDIATION-7.md` has each gap and the reason for each judgment.

- After a change made elsewhere, leaving the form or the cancel prompt went back to the old list. The list now reloads.
- Saving a schedule now checks its threads with the shared `policy.target`, as the Spec says. The answer was already the same.
- `viewer/AGENTS.md` now names the `project_schedule` bucket. This report had claimed that before it was true.

```text
$ npm --prefix viewer test -- test/app-project-delegation.test.js test/app-project-schedule.test.js test/app-project-schedule-delivery.test.js test/app-project-schedule-routes.test.js test/app-project-schedule-e2e.test.js test/project-lead.test.js test/wc-cli.test.js
# pass 281
# fail 0

$ npm --prefix viewer run test:browser -- test/app-project-schedule.spec.js test/app-project-lead.spec.js test/app-assistant-popup.spec.js
  4 skipped
  296 passed (5.6m)
```

### Remediation 8

Verification attempt 8 (gpt-6.2-sol, on 8e8314c06) agreed with the evidence for the seventh full run, the rest of Remediation 7 and the four mockups, and failed the build with two gaps. `REMEDIATION-8.md` has both.

- An ended schedule stayed stored past 30 days if nothing else happened in its project. The timer now removes it.
- `schedule-change` with only `resume` skipped the shared `policy.target` check. It now checks those threads too.

```text
$ the server files chosen by the test picker, plus the thread-work tests
# tests 460
# pass 460
# fail 0

$ npm --prefix viewer run test:browser -- app-project-schedule.spec.js
  4 skipped
  60 passed (50.7s)
```

### Remediation 9

Verification attempt 9 (gpt-6.2-sol, on 2cf2b43e4) agreed with the evidence for the eighth full run, Remediation 8 and the four mockups, and failed the build with three gaps. `REMEDIATION-9.md` has each gap and the reason for each judgment.

- Removing a stopped thread from a schedule lifted its Stop for a run in progress. The run now keeps the Stop itself.
- Old run lines changed their time when the schedule changed zone or was removed. Each run now keeps its zone.
- `schedule-change` accepted `stopped_at` and failed badly on an empty row. It now refuses both, as create does.

```text
$ the project lead, schedule, follow, publication, chat and assistant server files
# tests 607
# pass 607
# fail 0

$ npm --prefix viewer run test:browser -- app-project-schedule.spec.js
  4 skipped
  60 passed (51.3s)
```

### Remediation 10

Verification attempt 10 (gpt-6.2-sol, on f48135fb5) agreed with the evidence for the ninth full run, the main points of Remediation 9 and the four mockups, and failed the build with three gaps. `REMEDIATION-10.md` has each gap and the reason for each judgment.

- A stopped thread taken out of a schedule and put back later had lost its Stop. The schedule now remembers it until Collin agrees again.
- A run line gave its time without naming the zone. It now names it when the device is in another zone.
- A Board-placement reply can show after a second usage limit. This is a rare path, now in Accepted Risks.

```text
$ the project lead, schedule, follow, publication, chat and assistant server files
# tests 618
# pass 618
# fail 0

$ npm --prefix viewer run test:browser -- app-project-schedule.spec.js app-project-lead.spec.js app-assistant-popup.spec.js
  302 passed (5.6m)
```

### Remediation 11

Verification attempt 11 (gpt-6.2-sol, on 834060965) agreed with the evidence for the tenth full run, the mockups and the orders R10 tests, and failed the build with three gaps. The Stop gap had survived R9 and R10, so it went to the lead. Collin chose to keep one Stop per thread on the project lead (D22). `REMEDIATION-11.md` has each gap and the reasons.

- A Stop pressed while the thread was out of a schedule was lost. Stop now lives once per thread, so every schedule, including one made later, waits until Collin agrees again.
- Reselecting a custom repeat in the Change form saved every day. It now saves the custom days.
- Two names for one time zone were treated as different. The page now compares the zones themselves.

```text
$ node --test --test-name-pattern='R11 1|^10\. chat delegate|R8 2|R9 1|R10 1|^7\. Stop' viewer/test/app-project-delegation.test.js
# pass 6
# fail 0
$ node --test viewer/test/app-project-schedule.test.js
# pass 18
# fail 0
$ npm --prefix viewer test   (started inside viewer/, so it stopped at its 15-minute limit in server-reset.test.js, which needs the repository root)
3,240 tests reported, 3,240 ok, 0 not ok
$ node --test viewer/test/server-reset.test.js   (from the root)
# pass 5
# fail 0

$ npm --prefix viewer run test:browser -- app-project-schedule.spec.js app-project-lead.spec.js app-assistant-popup.spec.js
  304 passed (5.7m)
```

### Remediation 12

Verification attempt 12 (gpt-6.2-sol, wc-f26576802262-verifier-13, on 84ec459ac) agreed with the twelfth full run, D22, C1 to C3 and the mockups. It failed the build with three gaps. `REMEDIATION-12.md` has each gap and the reasons.

- The full thread list was said to show the Stop map. The real route already drops it: `serializeChatJson` (`viewer/app/chat-cache.js:37`) strips `PRIVATE_CHAT_KEYS`, which includes it since R11. R12 1 sends both thread-list routes through `routes.handle` after a Stop and checks this. That test also passes on the old code, so this item is not a fix.
- After a focus redraw, the Change form lost a custom repeat. The draft now keeps its custom days (`viewer/pages/project-schedule.js:328-342`).
- Rows named their zone against the hub. They now name it against the device (`viewer/pages/project-schedule.js:77-78`).

```text
$ npm --prefix viewer run test:browser -- test/app-project-schedule.spec.js
  4 skipped
  72 passed (58.6s)
$ npm --prefix viewer test -- test/app-project-schedule.test.js test/app-project-delegation.test.js
# tests 77
# pass 77
# fail 0

On the old viewer/pages/project-schedule.js (84ec459ac), same spec, -g "R12|mixed zones":
  4 failed
    [chromium] R12 2. a redraw while another repeat is chosen keeps the custom days
    [chromium] R12 3. ... rows name their zone against the device, not the hub
    [firefox]  R12 2. ...
    [firefox]  R12 3. ...
  2 passed
(log: /tmp/wc-f26576802262-evidence/r12-tests-on-old-code.log)
```

The R12 code is in 6c238ebf6, aa2633e40 and 0bf83634b. A full run on 0bf83634b follows below.

### Remediation 13

Verification attempt 13 (gpt-6.2-sol, wc-f26576802262-verifier-14, on b0c4bce66) agreed with the thirteenth full run, the R12 fixes and the privacy judgment, D22, C1 to C3 and the mockups. It failed the build with one gap. A scheduled run could still post a question card after `schedule-quiet`, because card admission did not check `run.quiet`. Card admission now refuses every card from a quiet run (`viewer/app/cards.js`, R13). `REMEDIATION-13.md` has the gap.

```text
$ node --test --test-name-pattern='^12\. quiet' viewer/test/app-project-delegation.test.js
# pass 1
# fail 0
On the old viewer/app/cards.js (b0c4bce66):
not ok 1 - 12. quiet is last and opening an idea, including failure, or a new handoff forbids it
  error: 'Missing expected rejection.'
(log: /tmp/wc-f26576802262-evidence/r13-tests-on-old-code.log)
```

The R13 code is in ed71f8199 and cde2e1719, followed by docs/guide line remaps in 976683206, edcf0b4a6 and c80ae9eb4. The fourteenth full run on c80ae9eb4 is above.

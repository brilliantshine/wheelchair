---
slug: lead-start-handoff-file
date: 2026-12-21
implemented-by: standard (gpt-6-luna) workers, standard (claude-sonnet-5-5) for R1 to R4; sub-lead (claude-opus-5-5) fixes after review
verified-by: []
---

# Completion Report — Lead start handoff file

Written for a hostile reviewer: every claim checkable, no claim without evidence.

All code below is from this run. Nothing in Prior Work was pre-existing.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Status flag `handoff: 1` | this run | `machine/lib/lead-input.js:677,713,755` | `machine/test/lead-input.test.js`, `viewer/test/app-lead-succession-init.test.js` |
| 1. Hub decides, fetches status, saves flag and gate or hold before dispatch, resends flag | this run | `viewer/app/sessions.js:1740,1749,1844,1859,1872,1877,1903` | `viewer/test/app-handoff-hold.test.js`, `app-restart-queue.test.js` |
| 2. File, folder, modes, digest, essentials within 24 KiB | this run | `machine/lib/handoff-file.js:11-167` | `machine/test/handoff-file.test.js` |
| 2. Receipt saved before typing, reuse on resend, permanent refusals | this run | `machine/lib/lead-input.js:895,989,1014-1020,1255-1275` | `machine/test/lead-input.test.js` (three refusals, buffered retry after restart, not saved/gone/changed) |
| 3. Pointer | this run | `machine/lib/handoff-file.js:111` | `machine/test/handoff-file.test.js`, `char-hook.test.js` |
| 4. `handoff-read` command and route | this run | `viewer/app/wc.js:99,452`, `machine/service.js:8561` | `machine/test/lead-input.test.js`, `viewer/test/wc-screen.test.js` |
| 5. Read state on every completion and receipt lookup | this run | `machine/lib/lead-input.js:128,616,2082`, `machine/lib/structured-turns.js:105-145` | `machine/test/lead-input.test.js` (each state, duplicate, late, structured Stop, receipt poll), `lead-delivery-integration.test.js` (idle check) |
| 5. Gated start opens only on `read` | this run | `viewer/app/succession.js:571` | `viewer/test/app-lead-succession-init.test.js` |
| 5. `handoff_hold`: blocking, exemption, follows the reservation, conversion | this run | `viewer/app/sessions.js:1570,1614,3302,3649-3664,3723-3729`, `viewer/app/lead-input.js:839-842,861-898,1041,1076`, `viewer/app/succession.js:545` | `viewer/test/app-handoff-hold.test.js`, `app-restart-queue.test.js` |
| 5. Retry with a fresh working entry | this run | `viewer/app/succession.js:1100-1111` | `app-handoff-hold.test.js`, `app-codex-missed-turn-end.test.js` (real hub and machine) |
| 5. Stop, replace, archive clear the hold | this run | `viewer/app/sessions.js:4755,5026`, `viewer/app/succession.js:482`, `viewer/app/threads.js`, `viewer/app/archive-confirmed.js` | `app-handoff-hold.test.js`, `app-handoff-restart.test.js` |
| 5. Reason sentence on the recovery card | this run | `viewer/app/succession.js:1053-1062` | `app-lead-succession-init.test.js`, `app-restart-queue.test.js` |
| 6. Sweep | this run | `machine/service.js:1361,1370` | `machine/test/lead-input.test.js` (cleanup test), `tmp-cleanup.test.js` |
| 7. Labels and private output | this run | `connectors/hub-common.js:106,107,233` | `viewer/test/app-chat.test.js` |
| 8. Rules and documents | this run | `protocol/app/lead.md`, `protocol/app/cards.md:312`, `machine/API.md`, `machine/AGENTS.md`, `viewer/AGENTS.md`, `viewer/app/API.md`, `docs/guide/` | guide line references compared by script with the base: every reference to a changed file still lands on the same line of code, except `held()`, whose own first line changed |
| Tests: real Codex, no model cost | this run | `test-support/real-tool-handoff.js` | output below |

## Check Once Built

| # | Result |
|---|--------|
| C1 | Failed verification 1 on Codex 0.172 or later; fixed in Remediation 1. `viewer/test/app-handoff-structured-stop.test.js` runs the real machine, the real Codex adapter and the real hub with a simulated Codex: a structured Stop arriving before the receipt has a turn id says `read`, the gate opens, the waiting message goes once. The machine test is `C1:` in `machine/test/lead-input.test.js`. A real Codex 0.172 is not installed here, so it was not run. |
| C2 | Pass for Codex 0.169.1 and Claude Code 2.1.353: all 24,410 bytes reach the next model request. **Not verified** for Antigravity (installed, no local endpoint tried) and Kimi (not installed). |
| C3 | Failed verification 3 (a resume was still queued); fixed in Remediation 3. `viewer/test/app-handoff-hold.test.js`, the `C3:` tests: ordinary switch, protected switch and the later model confirmation queue nothing; with the file read the resume is still queued. |
| C4 | Pass: `app-handoff-hold.test.js`, "C4: project lead with unread handoff and waiting messages does not auto-restart after pane loss", through `pollDead` and the queue sweep. |

## Measured sizes

| What | Bytes |
|---|---|
| Typed start-up text with the tool's role line, largest of four tools (kimi), same at 168.52 KiB and 1 MiB | 924 |
| Restart or import pointer | 603 |
| Pointer in the real-tool check (long path) | 680 |
| Largest Codex finish argument with the pointer, 1 MiB context, real Codex (varies with the checkout path) | 965 to 976 |
| `handoff-read` output at its fullest in that check | 24,410 |

## Deviations from plan

- A handoff folder with no session record is kept while a pane of that name is live or starting. The Spec removes it whenever there is no record.
- Automatic project-lead recovery also waits when the ended lead's gate is already recovering for a reason unrelated to handoffs, because its recovery card is open then.
- The pointer check over real tools covers Codex and Claude Code; the Spec asks only for Codex.

## Routers

`machine/AGENTS.md` names the new file and the sweep; `viewer/AGENTS.md` names the hold; root `AGENTS.md` lists `real-tool-handoff.js`.

## Validation evidence

Spec commands on `1615de8aa`, run side by side:

```text
machine: handoff-file, lead-input, lead-delivery-integration, char-hook
not ok 5 - bridge captures bridge_started_at before delayed stdin buffering and omits invalid optional metadata
# tests 80  # pass 79  # fail 1

viewer: succession-init, succession, restart-queue, handoff-restart, chat, durable-lead-delivery, handoff-hold, wc-screen, codex-missed-turn-end
not ok 117 - Codex structured startup completion after dropped ready releases exact first input
# tests 368  # pass 367  # fail 1
```

The first is a 200 ms timing test: it fails now and then, mostly under load, on both this commit and the base (confirmed by three verifiers with the same error; `machine/hook.sh` is unchanged). The second is a timeout ("current hub roster-ready proof"). It did not come back in 9 runs alone or 6 runs of its whole file, and neither did the base copy under the same load.

`node test-support/real-tool-handoff.js`:

```text
Context 1118506 bytes, pointer 680 bytes, handoff-read output 24410 bytes
PASS Codex finish notice, pointer: codex-cli 0.169.1: largest argument 965 bytes, no saved state in it
PASS Codex finish notice, old inline text (control): turn ran (1 request), notice never arrived
PASS Codex reads the whole output: 24410 bytes uncut (gpt-6.2-sol)
PASS Claude Code reads the whole output: 2.1.353 (Claude Code): 24410 bytes uncut
UNVERIFIED Antigravity and Kimi: no local endpoint is tried for them here
```

Whole suites before verification, each in two halves:

| Suite | Commit | Result |
|---|---|---|
| Machine | `90fec91d6` (before Remediation 1) | 1,983 of 1,990 pass; 7 fail |
| Viewer Node | `21dadc6ed` (before Remediation 1) | 3,588 of 3,612 pass; 24 fail |

Failures, compared with the base commit `63d567e950d4a333dd1a1dceb07f3e3bb7fc6009`:

| Failing tests | On the base |
|---|---|
| machine comparison-launch (3), folder-tools-launch (3), planning-sub-lead native drafter (1) | same failures |
| machine char-hook `bridge_started_at` (fails in the focused run above, passed in the whole-suite run) | fails there too |
| viewer app-planning-remote-single (16) | same 16, run side by side |
| viewer app-comparison-publication-integration tests 4-7, app-planning-approval S1, app-planning-experience S4 | same failures |
| viewer app-hub "a verifier report from its transcript…", app-native-pilot "scratch thread creates a native lead…" | pass on both when run again; failed once under load |
| viewer app-handoff-restart "held peer messages follow context…" | failed once, then passed 21 runs; cause not found |

The browser suite is part of the full run below.

### Full run and later checks

Tested commit: `6c4d64754e990dee5d1c82503b2460061db95b7c`, the one the last verifiers checked. `bash test-support/full-run.sh`:

```text
commit 6c4d64754e990dee5d1c82503b2460061db95b7c
suite viewer-browser exit 1 seconds 2720
suite viewer-node exit 124 seconds 903
suite machine exit 124 seconds 1216
suite test-support exit 1 seconds 318
suite sensitivity exit 0 seconds 13
suite codex exit 0 seconds 65
suite install exit 0 seconds 202
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 36
```

**This single run is not complete.** Its viewer Node and machine suites hit the runner's time limits (exit 124) while the browser suite ran beside them. Both were then run whole on the same commit with the runner's own commands, without the browser suite; both finished within the normal limits:

```text
suite viewer-node exit 1 seconds 761    # tests 3680  # pass 3657  # fail 23
suite machine exit 1 seconds 885        # tests 1990  # pass 1982  # fail 7
```

Failures also on the base commit `63d567e95` (same tests, run there):

- machine, 7: comparison-launch 3, folder-tools-launch 3, planning-sub-lead native drafter 1.
- viewer Node, 23: app-planning-remote-single 16, app-comparison-publication-integration 4, app-planning-approval S1, app-planning-experience S4, and app-follow-through-r19-check "multi-repo head change refuses Check before stub". The last is a race in the test: under load it failed 2 of 96 here and 1 of 96 on the base, both `202 !== 422` at line 179.
- viewer browser, 8: app-settings:781, background-settings-surfaces:124 (desktop and phone) and browser:2158 (2-minute timeout), each in Chromium and Firefox.

Failures under load that passed when run again on the same commit:

- viewer browser, 5: app-mockups:1276 (3), app-project-board:389 and :405. 40 of 40 pass when repeated five times, here and on the base.
- test-support, 6 (full-run 4, supervised-run 2): the whole suite then passed 116 of 116.
- machine, the timing failures of the first run (char-hook, folder-tools-launch 389, pi-turns, screen, server-lines, service): all pass in the complete run.
- viewer Node, app-hub "a verifier report from its transcript...": passes in the complete run.

Browser totals: 3,479 passed, 13 failed (above), 61 skipped, 162 did not run. The 162 follow app-settings:781 in a file that stops at its first failure, on the base too. Run without that test, the file passes here: 246 passed, 2 skipped.

### Two more full runs, by the lead

Tested commit: `5ae128f8aa243357b8256ba570cd9a2e4655b5da` (the commit above plus `docs/plans` files). `test-support/full-run.sh` with 4 browser workers, then also with `WHEELCHAIR_NODE_CONCURRENCY=6`. **Neither is complete:** viewer Node hit its 900-second limit both times.

```text
                 run 1             run 2
viewer-browser   exit 1    2725    exit 1    2856
viewer-node      exit 124   902    exit 124   901
machine          exit 1    1161    exit 1    1027
test-support     exit 1     256    exit 1     273
the other five   exit 0            exit 0
```

- When run 2 was cut off, only `app-hub.test.js` and `project-lead.test.js` were still running. The complete viewer Node run on `6c4d64754`, without the browser suite, is above.
- The change is not slower in the tests compared side by side with the base: 18 `app-hub` tests 33.2 s on both, `app-durable-lead-delivery` 11.9 s and 11.8 s, `app-switch` 6.0 s on both.
- Failures not listed above, run again alone here: machine pi-turns 140, screen 349, server-lines 127, service 263 (2), viewer app-codex-missed-turn-end 2018, browser app-project-board:410 (10 of 10) and the whole test-support suite (116 of 116) all pass. machine char-hook `bridge_started_at` fails alone on both commits.
- Run 1 only, not run again alone: machine service 4897 and Firefox app-project-lead:164. Both passed in run 2.

### A third full run, by the lead

Tested commit: `aeaa7265452c1342f817480f3b2f41429869060e` (only `docs/plans` files differ from the verified commit), on a quiet machine with 3 browser workers. **Not complete:** two suites hit their limits.

```text
viewer-browser   exit 1    3361
viewer-node      exit 124   902   (2,848 results reported; four files active, later files not reached)
machine          exit 124  1208   (1,785 results reported; cut off in try.test.js)
test-support     exit 1     260
the other five   exit 0
```

- New failures: machine service "manual Typing" (managed-turn) and three "confirmed Archive orders successor initialization" cases, and viewer app-native-special (Codex). Run again without the full load, the service cases pass 4 of 4 times on this branch and on the base, and app-native-special passes once on each. They have not been reproduced on the base under full load.
- The test-support failures (9, 10, 11, 102) are in tests that check timing or overlap. They were not run again alone after this run; that suite passed alone after run 2.

### Full run after merging main

Main moved on by about 2,000 commits and changed the test runner (file-level cache, split test files). Main was merged in as `ecd269873f1af9c9db35c1409519c9e4e9479587` (comparison commit `1ce85a268dc078addc94199c221f3070b9ec6724`). A verifier on another AI checked the merge: PASS, 1,315 focused tests, no failures.

Full run on `ecd269873`, with main's `full-run.sh` and its cache. The first run was cold and viewer Node hit its 900-second limit; the cache then kept every file that had passed, and two more runs finished every suite:

```text
                 cold run          warm run 2        warm run 3
viewer-browser   exit 1    1437    exit 0    292     exit 0      2
viewer-node      exit 124   902    exit 0    240     exit 0     21
machine          exit 1     610    exit 1    136     exit 1    117
test-support     exit 1     167    exit 1    165     exit 1    168
the other five   exit 0            exit 0            exit 0
```

Every remaining failure also fails on main, with the same tests and errors: machine folder-tools-launch 17, 18, 19; test-support full-run 1 to 4; machine screen under the cached runner's environment (screen.test.js:413, 422 !== 409; 44 pass / 4 fail on both). None of these files is changed by this branch.

## Known gaps / residual risks

- Codex 0.172 or later was tested with a simulated Codex only.
- Two rare paths are accepted (PLAN.md, Accepted Risks), both after typing over a large restart message within seconds of it: a recovery card that was not needed, and on a Claude lead interrupted with Esc no recovery card, only the stalled-queue card after 3 minutes.
- Antigravity and Kimi: the full 24 KiB output is not proven to arrive uncut.
- Existing Codex fixtures write transcript files into the real `~/.codex/sessions/2026/12/06/`. That was so before this change.
- The canonical clone holds an uncommitted workaround in `viewer/app/succession.js` for one thread. It can block updating that clone and should go once this change is installed.

## Remediation rounds

### Remediation 1

One gap, in REMEDIATION-1.md: a structured Stop that arrives while the handoff receipt is still pending carried no read state, so the start-up gate never opened. Fixed as R1 (claude-sonnet-5-5): `machine/lib/structured-turns.js` asks the Codex adapter whether this turn holds that exact message, and `machine/lib/lead-input.js` adds the state when a completion is attached later.

```text
machine: lead-input, handoff-file, lead-delivery-integration, codex-stop-completion, codex-missed-turn-end
# tests 117  # pass 117  # fail 0
viewer: handoff-structured-stop, handoff-hold, succession-init, codex-missed-turn-end, restart-queue
# tests 102  # pass 102  # fail 0
verifier's script, file read: event handoff read, hub gate open (event first; no event; 900 ms deadline)
```

The whole-suite results above are from before this fix; the full run covers it.

### Remediation 2

One new gap, in REMEDIATION-2.md: on the older Codex hook, an unread restart message whose turn ended before its receipt had a turn id left `handoff_hold` set with no card. Fixed as R2 (claude-sonnet-5-5) in `viewer/app/lead-input.js:885`: a receipt whose turn has ended recovers even when no completion was saved with it.

`viewer/test/app-handoff-structured-stop.test.js` now runs the real machine and hub over message (new lead, large restart), route (older hook, structured Stop), timing (receipt bound, receipt pending, end before the prompt is in the transcript), end (normal, usage limit) and read or unread, plus a Claude lead. Without the fix exactly the four unread restart cases on the older hook fail. `viewer/test/app-codex-missed-turn-end.test.js` runs the late case through the card and **Keep going**.

```text
machine: lead-input, handoff-file, lead-delivery-integration, codex-stop-completion, codex-missed-turn-end
# tests 117  # pass 117  # fail 0
viewer: handoff-structured-stop, handoff-hold, succession-init, codex-missed-turn-end, restart-queue, durable-lead-delivery, handoff-restart
# tests 237  # pass 237  # fail 0
```

### Remediation 3

Two new gaps, in REMEDIATION-3.md, both fixed by claude-sonnet-5-5 workers.

R3: an account switch before the file was read showed the card but still queued "Carry on from where you stopped". No resume is queued while the start-up gate is closed (`viewer/app/sessions.js:3777,3923,3943,3954`, `viewer/app/lead-recovery.js:528`).

R4: typing over a large restart message in the lead's terminal left `handoff_hold` set for good. It was the third gap of one kind, so the fix covers the class: in `viewer/app/lead-input.js:861-898` the hold is settled once the message can make no more progress (taken over, absent on the machine, or a final lookup error), after any turn the user started has ended. `reports/R4.md` lists every way a held message can end and what settles the hold. The machine accepts the read after a takeover (`machine/service.js:8578`).

```text
R3, viewer: handoff-hold, succession-init, restart-queue, switch, hub
# tests 338  # pass 338  # fail 0
R4, machine: lead-input, handoff-file, lead-delivery-integration, codex-stop-completion, codex-missed-turn-end
# tests 117  # pass 117  # fail 0
R4, viewer: the Remediation 2 list, hub, message-start, terminal-typing-integration, project-lead-attachment-history
# tests 489  # pass 489  # fail 0
```

---
slug: terminal-free-everywhere
date: 2026-12-28
implemented-by: standard (gpt-6.1-terra, effort xhigh); T2b's last attempt heavy (gpt-6.2-sol); integration fixes by the sub-leads (claude opus)
verified-by: [gemini-4-neon (attempt 2 at a12ce44d5, attempt 3 at f75734a85)]
---

# Completion Report — Agents run without terminals everywhere

Written for a hostile reviewer: every claim checkable, no claim without evidence.
Short paths are those of the Spec. Each task's own report, with its test-by-test table, is in `reports/`.

## Spec coverage

Every row was built in this run. Prior work is not listed because the plan names none.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| 1. `INSTALLED` default, all kinds, no sandbox | this run | `machine/lib/native/selection.js:443`, `:452` | `native-providers.test.js` (no block, five AIs for every kind) |
| 1. `nativeEveryProject`, also the shell grant | this run | `selection.js:11`, `:25` | same file: second project without restart, symlinked path |
| 1. Old `native_runtime` block ignored, one log line | this run | `machine/service.js:1233` | same file: block naming another project, invalid block |
| 1. Hub's `required_native_protocol` retired | this run | `viewer/app/machine-client.js:79` | `app-machines.test.js` |
| 1. Inventory asks `selection.js`; fleet follows the switch | this run | `machine/native-inventory.js:270`, `:309` | fleet test in `native-runner.test.js` |
| 1. Startup flags win over default and switch | this run | `selection.js:452` | `native-providers.test.js` |
| 2. WSL gate | this run | `test-support/smoke/native-build-live.js:82` | passed once on `f75734a85`, exit 0, four native roles; `reports/T8.md` |
| 2. Mac gate | this run | `.github/workflows/ci.yml:71` | **pending: the lead's Mac jobs on the pull request** |
| 3. Switch stored and routed | this run | `machine/service.js:8444` | `native-providers.test.js`: auth, bad value, failed save, unknown keys |
| 3. Hub route, cache cleared | this run | `viewer/app/routes.js:380` | `app-harnesses.test.js`: cached status, then the next lead start |
| 3. Settings switch, four texts | this run | `viewer/pages/settings.js:3493-3505` | `app-settings.spec.js` |
| 3. One rule for every start | this run | `selection.js:336`; `machine/service.js` `startNamed` | table test in `native-providers.test.js`, both ways |
| 3. Hub's view of a start | this run | `viewer/app/start-problems.js:18` | `start-problems.test.js`, `app-harnesses.test.js` |
| 3. Restart and handover protocol | this run | `start-problems.js:33`; `live-restart.js:1312`, `:1335`, `:1741`; `succession.js:197`, `:978`, `:1113` | `app-native-pilot.test.js`: handover, live and gated restart, both directions |
| 3. Version check before the stop | this run | `live-restart.js:299`, `:1311`, `:1658` | `app-live-restart.test.js` |
| 3. Never two leads | this run | `selection.js:165`, `machine/service.js` `startNamed` | `native-providers.test.js`: saved and in-flight starts |
| 3. An uncertain message is not resent | this run (test only) | no new code, as the Spec says | `app-native-pilot.test.js` |
| 4. Group lead | this run | `selection.js:89`, `:82` | `multi-repo-workspace.test.js`, `app-native-pilot.test.js` |
| 4. Assistant, project lead, grouped project lead | this run | `selection.js:72`, `:203` | same files |
| 4. Crashed terminal lead counts as stopped | this run | `selection.js:165` | `multi-repo-workspace.test.js` |
| 4. Existing plan adopted | this run | `machine/lib/native/documents.js:142`, `viewer/app/sessions.js:1076` | same files; the new lead starts a mapper |
| 5. Status fields; per-project map gone | this run | `machine/service.js:7889`, `selection.js:378` | `native-providers.test.js` |
| 5. A retry keeps its first choice | this run | `machine/service.js` `startNamed` | `native-providers.test.js`: saved and in-flight |
| 5. Line for an old AI program | this run | `start-problems.js:121` | `start-problems.test.js`, `app-needs.spec.js` |
| 6. Claude helper and skills, foreground only | this run | `connectors/claude/native.js:90-95` | `native-providers.test.js`, `native-runner.test.js`; T9 |
| 6. Helper text is never the lead's | this run | `connectors/claude/native.js:44` | `native-providers.test.js`; T9 |
| 6. Codex helpers stop with the lead | this run | `connectors/codex/native.js:21-27`, `:127-133` | `native-providers.test.js`; T9 row 3 |
| 6. Kimi and Antigravity helpers by exact name | this run | `connectors/kimi/native.js:6`, `connectors/agy/native.js:18`, `connectors/native-acp.js` | `native-providers.test.js`; T9 |
| 6. Pi skills | this run | `connectors/pi/native.js:16` | `native-providers.test.js`; T9 |
| 6. `ownAccess`, web for a project lead's researcher | this run | `selection.js:36` | `app-native-special.test.js` |
| 6. Instructions per AI | this run | `machine/lib/native/tools.js`, `viewer/app/settings.js` | `native-runner.test.js`, `app-settings.test.js` |
| 6. Personal tool servers | this run | `machine/lib/personal-tools.js:10`, `:58`, `:74`; `machine/lib/native/lead.js:421-448` | `personal-tools.test.js`, `native-providers.test.js`; T9 |
| 6. Compaction limit, Claude and Codex (D23) | this run | `machine/lib/native/lead.js:365`, `connectors/claude/native.js:23`, `connectors/codex/native.js:37-41` | `native-providers.test.js`: new, resumed, combined, no limit, real start; both installed CLIs accept it and refuse a bad value (`reports/T11.md`) |
| 6. Antigravity's limit (D23), seven rules | this run | `connectors/native-acp.js:262-277` (when), `:48-57` (the end), `:114-119` (nothing shown), `connectors/agy/native.js:14`, `connectors/agy/manifest.js:43` (note), `viewer/app/sessions.js:1078` | `native-providers.test.js`, `native-runner.test.js` (death mid-compaction), `app-native-pilot.test.js` (queued message; reply kept and message not resent after a death), `app-compaction.test.js`; live trial in `reports/T13.md` |
| 7. Login environment | this run | `machine/lib/native/shell.js:52-155` | `native-runner.test.js`; zsh on the Mac jobs |
| 8. Why it did not start or stopped | this run | `runner.js:14`, `owners.js:142`, `machine/service.js:7798`, `:9324`, `viewer/app/sessions.js:487`, `viewer/app/problem-report.js:24-40` | `problem-report.test.js`, `app-native-pilot.test.js` (all four launch paths) |
| 9. Mac build step; zero matches fail | this run | `.github/workflows/ci.yml:71-81` | command run locally by T6: passing, no-match and failing cases |
| 10. Terminal fixtures explicit | this run | `machine/test/helpers/service-fixture.js:200`, `viewer/test/helpers/real-machine.js` | the suites below |
| 10. Docs, routers, guide | this run | files listed in `reports/T7.md` | `Source:` check in `reports/T7.md`: 1,596 references, 0 invalid |

## Deviations from plan

- **D19, D20, D22.** Codex and Pi start with the machine service's environment whenever they may load personal servers. Codex loads the person's own servers in every role and has full access in every role, as on main. The docs say so.
- **Startup options that do not require native** keep today's "native if it fits, else a terminal" (`selection.js`, answer `auto`).
- **A gated restart** saves that its stop was sent, so a second version check cannot cancel it after the lead has stopped.
- **Grouped project leads** use no terminal; section 4's fallback was not needed.
- Every smaller choice is a `Choice:` line in PLAN.md's Log.

## Routers

- `machine/AGENTS.md`: `lib/personal-tools.js` added. `connectors/README.md`: native adapters described as they are now; `signInEnv` for every AI. No ownership moved.

## Validation evidence

### Check Once Built

| # | Owner | Result |
|---|---|---|
| 1 | T9 | **Pass**, real accounts. Kimi: context fell from 191,988 to 23,881 tokens (window 262,144), the session recorded `full_compaction.begin` and `.complete`, and the thread answered two more reads and a further turn. Antigravity: 534,181 to 30,594 tokens (window 1,048,576), a checkpoint recorded, and the thread answered afterwards. `reports/T9.md`, Corrected compaction trials |
| 2 | T9, T3a | **Pass by test; not seen live.** Neither AI asked permission for its helper in the live trials, so there was no request to approve. A live request for another tool (`run_command`) was refused. Approval by exact name is proven by the renamed-call and doubled-name cases in `native-providers.test.js`. `reports/T9.md`, sections 5 and Follow-up |
| 3 | T9 | **Pass**, real account, two runs: the researcher called Codex's web search inside its `exec` tool and got results. Codex runs with full access in every role, as on main (D20). `reports/T9.md`, sections 6 and Codex follow-up |
| 4 | T9 | **Pass**, the "shows as failed" half: a server that demanded a sign-in was reported failed and the lead carried on. No real sign-in was used. `reports/T9.md`, section 7 |
| 5 | T4's zsh test, on the Mac jobs | pending; zsh is not installed on hearth |

### Trials before merge

P6, real accounts on hearth, in `reports/T9.md`:

| What | Claude | Codex | Kimi | Antigravity | Pi |
|---|---|---|---|---|---|
| Helper; its word not shown as the lead's | pass | pass | pass | pass | has none; its instructions say so |
| Skill | pass | pass | pass | pass | pass; one early miss, then passes |
| Local personal server | pass | pass, file-configured | pass | pass | pass |
| HTTP server | not tried | not tried | pass | pass | not tried |
| SSE server | not tried | not tried | pass | skipped and named, as designed | not tried |

- Switch off, restart, switch on, restart: pass on Pi, with the running lead answering in between.
- Interrupted Codex lead: pass. In all three runs the helper's turn was aborted within 12 ms of the lead's.
- Antigravity's saved limit, set to 100,000 in Settings: pass, one scratch conversation. It compacted once, in 9.188 seconds. Antigravity's own usage was 126,266 tokens before and 20,247 after the next turn. A message queued meanwhile was delivered once and answered, and the agent still knew an earlier word. The compaction added two transcript rows, `USER_INPUT` and `CHECKPOINT`, and no reply (read from the CLI's transcript by the sub-lead); neither showed in the chat. The hub's `context_tokens` is empty for agents without a terminal, as on main, and is not evidence here (see the Log). `reports/T13.md`
- P5, rehearsed on hearth, real Claude account, four roles, in a separate clone: the script first failed because it did not register its plan the way the installed default requires (see the Log). After the fix, three runs out of three passed: "Verified exact merge, pinned test proof returned to coordinator, four native sessions and archive", then "Verified no marked fixture process remains". About 33 seconds and at most 473 MB each.
- P5, the WSL build (T8, `reports/T8.md`): passed on `f75734a85`, run once, on the installed default with Claude in all four roles. Exit 0, with "Verified exact merge, pinned test proof returned to coordinator, four native sessions and archive" and "Verified no marked fixture process remains".
  - Limits: `MemoryMax=3G`, `CPUQuota=400%`, `nice -n 19`, `ionice -c3`, `CUDA_VISIBLE_DEVICES` empty. Available memory was 6313 MiB before, 5864 MiB at the lowest one-second sample and 6324 MiB after. All 19 fixture processes sampled were in the capped scope; one shorter than the sampling interval could have been missed.
  - The machine's own `machine.json` hash, service PID and start time, tmux sessions, session keys and Python processes were identical before and after. The sub-lead confirmed all but the session keys separately, read-only. The scratch folder was removed.

### Integrated runs before verification

```text
02b1ee2bb  machine 142/142 files, viewer Node 215/215 files
44e7ad32d  [cache] viewer-node: 22 passed, 1 failed, 192 cached
c7ff4edfe  app-native-special.test.js under load: 64 runs, 0 failures (7 of 48 before the fix)
758fd0f82  machine native-providers, native-runner, session-compaction: 285 passed, 1 skipped (no zsh)
758fd0f82  viewer app-compaction, app-native-pilot, app-settings, app-live-restart, app-chat, connectors-chat-coords: 370 passed
```

The one failure was a timing fault in the test itself, also on main; see the Log.

### Verification

Attempt 1 closed without a verdict (see the Log). Attempt 2, one Gemini verifier in a fresh round: **PASS** on `a12ce44d5e72a8656c9f91d43545e4af412fca66`, no gaps. It ran the Spec's targeted commands: machine 426 passed; native runner 175 passed, 1 skipped (no zsh); the Mac build step's test 1 passed; viewer Node 606 passed; test-support 1 passed; browser 155 passed, 1 skipped; 1,596 guide references, 0 invalid.

Attempt 3, a fresh Gemini verifier on `f75734a85059077e9b960d5a8d95702d1166041f` after the build script fix: **PASS**, no gaps. Machine 338 passed; native runner 175 passed, 1 skipped (no zsh); viewer Node 198 passed; the Mac build step's test 1 passed.

### Full run and later checks

**The final code commit**, one run, `summary.txt`. The runner ran the files whose inputs had changed and reused recorded passes for the rest:

```text
commit f75734a85059077e9b960d5a8d95702d1166041f
suite viewer-browser exit 0 seconds 88
suite viewer-node exit 0 seconds 14
suite machine exit 0 seconds 1
suite test-support exit 0 seconds 57
suite sensitivity exit 0 seconds 1
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
```

**Before the script fix**, on `a12ce44d5`, there were two runs.

The second, `summary.txt`:

```text
commit a12ce44d5e72a8656c9f91d43545e4af412fca66
suite viewer-browser exit 0 seconds 35
suite viewer-node exit 0 seconds 18
suite machine exit 0 seconds 14
suite test-support exit 0 seconds 54
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 1
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
```

The runner reused recorded passes for files whose inputs had not changed (most of them from the first run) and ran the rest, including the five below.

The **first run**, on the same commit, was red in three suites, with one failing test in each of five files: `app-quiet.test.js`, `app-follow-through-http.test.js`, `service-live-restart.test.js`, `app-merged.spec.js` and `app-mockup-png.spec.js`. The branch changes none of these files.

- All five passed in the second run. The first four had also passed when run alone.
- The first run's log kept only the end of each Node file's output, so the names of its three failing Node tests are not known.
- The three Node files were then run 90 times under load on each commit: 10 failing runs on `a12ce44d5`, 13 on the comparison commit `4384026ba`. Four tests failed on both, with the same error at the same line: "replayed result delivery leaves a later stall untouched", "multi-repo member change refuses Check before offer", "multi-repo url change refuses Check before working" and "succession idle candidate gates input and emits attempt readiness". Other tests failed once on one commit only. One run on the comparison commit finished its tests but never exited, and was stopped by hand; it counts among the 13.
- The two browser failures were not repeated on the comparison commit. `app-merged.spec.js` timed out waiting for its Send button to be enabled. `app-mockup-png.spec.js` could not find Firefox's downloaded file.

## Known gaps / residual risks

- PLAN.md, Accepted Risks.
- **A command a Codex helper already started can outlive the interrupted turn.** The helper itself stops. In two of three live runs its shell command was still running 30 seconds later. That is Codex's own rule for interrupted turns: with Codex 0.180.0 alone and none of Wheelchair's code, a command also survived `turn/interrupt`, in both of two runs. Stopping the agent ended it both times (one run with SIGTERM, one with SIGKILL).
- **Codex gives a personal server only basic variables** plus the ones its entry lists in `env_vars`. The guide says so.
- `app-codex-missed-turn-end`, `app-project-schedule-e2e` and `branch-name` fail with an empty home folder, on main too.
- `screen.test.js` sometimes fails under load, on main too. So do `app-quiet`, `app-follow-through-http` and `service-live-restart` (see the full run).

## Remediation rounds

No verifier gap. One fix after attempt 2 passed, found by rehearsing T8: `test-support/smoke/native-build-live.js:170-175` registers the fixture's plan through its lead, and `:65`, `:73` ask for the exact test command.

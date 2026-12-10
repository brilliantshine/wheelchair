---
slug: antigravity-usage-split
date: 2026-12-09
implemented-by: "GPT, Gemini and Claude workers; GPT sub-lead integration"
verified-by:
  - round: 1
    lane: GPT 6.2 Sol (requested Claude)
    checks: GPT, Claude and Gemini implementing lanes
  - round: 2
    lane: Claude Opus 5.5
    checks: first remediation and integrated build
  - round: 2
    lane: GPT 6.2 Sol
    checks: first remediation and integrated build
  - round: 7
    lane: Claude Opus 5.5
    checks: approved isolated scenarios and sixth remediation
  - round: 8
    lane: Claude Opus 5.5
    checks: exact fixture retries and repository-law review
---

# Completion Report — Antigravity usage split

Approved Thorough plan commit `45d5231b7`, approval `20d1452d-5b69-4bad-8218-659f6517b998`.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Independent model and Usage entries under one physical account, one sign-in and one provider switch | this run | `viewer/pages/settings.js:2798`, `viewer/app/settings.js:713`, `viewer/app/usage.js:910`, `connectors/agy/selection.js:13` | Models, Usage and Accounts Playwright fixtures in Chromium and Firefox; provider and route fixtures |
| 1. Optional explicit pool, legacy physical transport and connector registry | this run | `viewer/app/agy-placement.js:91`, `viewer/app/wc.js:105`, `viewer/app/sessions.js:607`, `machine/service.js:4369` | Explicit pool and legacy launch fixtures; registry export and name guard |
| 2. Discovery, custom aliases, effort variants, first-open remote union and target admission | this run | `codex/model.sh:405`, `viewer/app/agy-catalog.js:99`, `viewer/app/routes.js:672`, `viewer/app/agy-admission.js:22` | Catalog, pin script, target admission, Settings API and Models browser fixtures |
| 2. Versioned pin storage, migration, inheritance and order; independent reserve and placement rechecks | this run | `codex/model.sh:164`, `codex/model.sh:602`, `viewer/app/settings.js:565`, `viewer/app/agy-placement.js:226`, `viewer/app/balancer.js:200` | Pin script, Settings, balancer, and reserve fixtures |
| 3. Fixed pool, model, account, target, effort and generation through interactive start, planning and live replacement | this run | `viewer/app/sessions.js:692`, `viewer/app/planning.js:472`, `viewer/app/live-restart.js:929`, `viewer/app/threads.js:554`, `viewer/app/succession.js:987`, `machine/service.js:1446` | Interactive start, planning, live/stopped/gated restart, succession and machine admission fixtures; required checks 2–4 |
| 3. Existing sessions keep bound identity; same-pool restart checks and quota attribution | this run | `viewer/app/live-restart.js:215`, `viewer/app/threads.js:554`, `viewer/app/sessions.js:2099`, `viewer/app/usage.js:789` | Live/stopped restart and attribution fixtures; required check 3 |
| 3. Aside fork/resume, Think harder, retirement, recovery and result attribution | this run | `viewer/app/asides.js:49`, `viewer/pages/aside.js:86`, `machine/lib/aside-turns.js:110` | Aside Node and browser fixtures and authenticated machine restart integration; required check 5 |
| 4. Versioned dual probes, validated buckets and missing or failed observations | this run | `connectors/agy/machine.js:46`, `machine/service.js:4915`, `viewer/app/usage-poll.js:53`, `viewer/app/usage.js:612` | Split parser, usage and machine protocol fixtures; required check 1 |
| 4. Durable generation, legacy hold migration and machine-keyed third-party history | this run | `machine/lib/agy-sign-in.js:7`, `viewer/app/usage.js:550`, `viewer/app/agy-usage.js:9` | Accounts, admission and usage fixtures; required checks 1–2 |
| 4. Freshness, monotonic observations, independent holds and reset rendering | this run | `viewer/app/usage.js:653`, `viewer/app/usage.js:789`, `viewer/app/usage.js:910`, `viewer/pages/settings.js:2798` | Usage, standalone-account, and browser fixtures |
| 5. Same-commit and split capability gates, legacy Gemini routes and ledgers | this run | `viewer/app/agy-admission.js:22`, `machine/service.js:4369`, `machine/service.js:4915`, `machine/service.js:1446`, `machine/lib/aside-turns.js:110` | Registry and connector roundtrip, machine, aside and restart fixtures |
| 6. Isolated validation and public API/guide updates | this run | `docs/guide/agents-and-models.md:29`, `viewer/app/API.md:157`, `machine/API.md:318` | Focused gates below and T7's source-reference audit |

## Deviations from plan

None.

## Routers

Updated `machine/AGENTS.md` for machine-side sign-in generation and `viewer/AGENTS.md` for the usage, admission, catalog and placement modules. Updated `connectors/README.md` to identify the shared selection mapping and connector usage surface.

## Validation evidence

| Check Once Built | Owner | Integrated evidence |
|------------------|-------|---------------------|
| 1. Old probe after sign-in | T3 | The usage fixture holds the old probe across sign-out and sign-in. Returning room in both old windows leaves the new generation ineligible. A fresh current-generation probe restores eligibility. |
| 2. First POST after sign-in changes | T2 | The machine rejects the stale first dispatch before spawning and returns the saved receipt for an already admitted identity. Accounts fixtures cover durable login challenge and generation across restart. |
| 3. Confirmed catalog miss leaves the live source up | T5 | The live restart route reports a missing configured model in the successful catalog result. The integrated hub fixture in `viewer/test/app-agy-cold-restart.test.js` checks the authenticated catalog-client path and verifies the source remained live, no stop reached the machine and no replacement POST ran. |
| 4. Original POST wins before retirement | T16 with T2 machine coverage | The planning fixture delays the original authenticated HTTP POST past a pin change. Both orderings pass with the real MachineService admission logic. The original is admitted just before retirement, or retirement waits while the POST is in flight. The hub reconciles the original tuple with one POST, no stop or DELETE and no replacement. The machine protocol fixture also checks the same session instance and one spawn. |
| 5. Lost aside retirement reply across machine restart | Sub-lead with T2 and T6 | `viewer/test/app-aside-retirement-integration.test.js` drops the retirement response, restarts the authenticated machine fixture over the same ledgers, recovers the receipt, dispatches the pending input once under a different ID and gets 409 on the delayed old POST. |

Focused suite results on the integrated build:

- `bash codex/test/run.sh` → `RESULT 249 passed, 0 failed`.
- `node connectors/export.js --check` → exit 0.
- Machine fixture wrapper covering accounts, Antigravity launch, aside ledger, connector roundtrip and contract, name guard and split parser → 45 passed, 0 failed. The additional admitted-before-retirement ordering passed with the name guard in a focused rerun.
- Integrated live/stopped/gated restart, ordinary split dispatch, planning and CLI gate → 96 passed, 0 failed, including exact unchanged replay after an absent lookup. The final connector name guard passed both checks.
- Integrated succession policy, automatic succession and gated restart fixtures → 88 passed, 0 failed.
- Focused usage and aside suite for target-scoped refresh → 95 passed, 0 failed.
- Approved viewer Node command (settings, model options, balancer, usage, asides and harnesses) on the final production tip → 216 passed, 0 failed.
- Viewer focused settings, models, balancer, usage, asides, harnesses, defaults, catalog, placement and authenticated aside recovery fixtures → 236 passed, 0 failed.
- Integrated planning split, approval, experience, remote single/multi and lead succession initialization and routing → 48 passed, 0 failed, including both real-machine planning race orderings.
- `npm --prefix viewer run test:browser -- app-settings.spec.js app-accounts.spec.js app-asides.spec.js` → 400 passed, 2 existing skips, covering Chromium and Firefox.
- Guide and API citation bounds audit → 1,205 citations in 19 files, 0 errors. `git diff --check` → exit 0.

### Full run and later checks

Rounds 7 and 8 passed independent verification and exposed fixture failures in the exact full runs. The summaries, comparison evidence and repairs are in [REMEDIATION-7.md](REMEDIATION-7.md) and [REMEDIATION-8.md](REMEDIATION-8.md). The last fixture repair awaits the next full run.

## Known gaps / residual risks

A Google sign-out/sign-in outside the machine service has no generation signal if the CLI never reports a definite sign-out. The approved plan uses normal freshness and re-probing in that case.

## Remediation rounds

### Round 1

GPT 6.2 Sol checked `aea2a3d6e9f48ce22f22fccd9e6417fb380d3a9f`. The verifier passed the approved focused gates and all five Check Once Built rows. Six additional checks needed fixes. The findings, reproduction paths and assignments are in [REMEDIATION-1.md](REMEDIATION-1.md). The remediation fixes and validation are committed.

| Findings | Accepted fixes | Integrated evidence |
|---|---|---|
| Registered hostname and exhausted Gemini aside | T18 and T21, 7592ab0ce and integrated fixtures | 55 checks passed, including an authenticated start POST with the exact model, pool and generation, and zero aside POSTs for a measured exhausted window. |
| Gated replay | T19, d7e2d308f | 172 restart and succession checks passed, including hub restart after a dropped POST, exact replay, and safe recovery of admitted receipts. |
| Same-commit saved ordinary and planning starts | T20, 775f4c385 | 72 integrated checks passed. Incompatible or unreachable status suppressed POST, while an admitted receipt remained collectible. |
| Legacy aside admission evidence | T22, bcecfc83c | 42 integrated checks passed. The authenticated admission receipt restores model and pool while preserving an unknown original generation. |
| Omitted Gemini window display | T23, fdbaace66 and 425415409 | 65 integrated checks passed. The Accounts tests passed 146 in Chromium and Firefox. A first partial split probe preserves a pre-upgrade measured blocker while displaying the omitted window as unknown. |

The verifier's six isolated reproductions also passed on the combined remediation. The full run awaits the next independent verdict.

### Round 2

Claude and GPT checked `6143e97125c8a40cb11624eee812752e2efd4f0e`. The original six reproduction cases passed. The new findings and assigned checks are recorded in [REMEDIATION-2.md](REMEDIATION-2.md).

| Findings | Accepted fixes | Integrated evidence |
|---|---|---|
| Fresh quota on frozen ordinary, planning, normal live, gated and aside starts | T24, T25 and T26 | All 142 integrated ordinary, planning and restart checks passed. The original verifier's saved-start, live and gated reproductions passed. A saved aside keeps its input during exhaustion and admits the same POST after quota returns. |
| Gated continuation after retirement | T25, e99372433 | The same logical restart proceeds inside its pool after durable retirement. All 173 integrated gated, live and succession checks passed. |
| Reset and retry in thread wait messages | T27, 3eb3c301f | Four browser checks passed in Chromium and Firefox, covering unknown reset, measured reset, retry and existing sign-in text. |
| Placement and characterization fixtures | T28 and T29, 4bd88d15d | The strengthened tests use valid input for positive cases and check the invalid model family response. All 21 checks passed. |
| Guide source references | T30 | Source lines were remapped against the first verified commit and the final remediation. The guide audit checked 1,205 citations across 19 files. |

### Round 3

Claude and GPT checked `e3f2a4ef2ced868d9bf33a05c423a9ed5d102422`. Both passed the approved gates, all five Check Once Built rows and the earlier retry cases. Claude passed the candidate. GPT found seven remaining cases. Their reproduction details and owners are recorded in [REMEDIATION-3.md](REMEDIATION-3.md).

| Findings | Accepted fixes | Integrated evidence |
|---|---|---|
| Normal and gated lost retirement replies | T31, `6f29883f3`, and T32, `7410dfb4c` | Exact inspection recovers the durable retirement even when the retirement reply remains unavailable. A pending fence suppresses replay if the pin reverts. Both original restart reproductions pass, retaining the same attempt and pool. |
| Gated first refusal and conversational continuity | T37 and T38, `7410dfb4c` | Stale catalog evidence is invalidated. A 30-second retry bound holds placement until refreshed evidence, then the original restart proceeds in its pool. The new lead gets the original stopped predecessor, recent reply and queued input. The integrated restart, succession and planning suite passed 216 checks. Nine independent regression wrappers passed, including a visible wait through model removal and restoration. |
| Saved aside missing model | T33, `a16651a9d` and `a1c68fa32` | An uncertain catalog retains the frozen turn. A confirmed absence safely retires it and leaves a single queued input for Retry in the original pool. The new ID uses the current pin. The viewer aside and placement gates passed 49 checks and the machine aside and name-guard gates passed 13. |
| Gated wait status | T35, `35237dede`, with T31 and T32 | The API exposes the current pending reason. Agents shows it across reload and clears it when the attempt completes. Four isolated browser runs passed across Chromium and Firefox, on desktop and phone. |
| Retry vs. refill | T34, `03df141d8` | Measured reset and retry-only deadlines remain separate in both real quota projections. The focused usage and placement suite passed 118 checks. |
| Guide reference | T36 | The Agents outcome now cites `viewer/app/API.md:218`. The latest source audit checked 1,208 guide and API citations with zero errors. |

The machine gate passed 42 checks. The usage, planning and authenticated aside recovery gates passed 73 checks together, and the cold preflight, placement and saved aside model gate passed 17 checks. These passes cover the five required scenarios on the remediated paths. Round 4 checked the integrated candidate.

### Round 4

Claude and GPT checked `8e10bd3766d28c59879a653d2402493b1317653e`. Both passed the approved gates and all five Check Once Built rows. They independently cleared the seven previous findings, including the exact retirement recovery and the published wait reason. Claude passed the candidate. GPT filed three more normal-use cases, recorded in [REMEDIATION-4.md](REMEDIATION-4.md).

| Findings | Accepted fixes | Integrated evidence |
|---|---|---|
| Gated restart across a sign-in generation change | T39, `948ef51ed` | The original generation fails first admission. After the exact retirement is recovered, the same restart keeps the original context and waits in the saved pool. A current-generation probe permits one new identity. The original generation reproduction passed. |
| Confirmed Gemini catalog omission after preflight | T40, `7af2efbe8`, and T42, `dd6354c9e` | Both restart types wait visibly in Gemini while the current catalog confirms the model is missing, including after the refusal retry interval. Restoring the model sends one fresh identity within the same restart attempt. The integrated restart and planning suite passed 221 checks. The 91 shared admission and placement checks passed. The exact normal and gated reproductions passed. |
| Resetless retry while measured quota is stale | T41, `20dda20ab` | The same current generation carries its retry deadline through stale, absent and unusable observations, with no refill estimate. Old and expired holds are excluded. The 19-minute-old reproduction passed and the full focused usage and placement check passed 134. |

All four original Round 4 reproduction files exited 0. The guide and API audit checked 1,211 citations across 19 files and `git diff --check` passed. Round 5 rechecked the integrated repairs.

### Round 5

Claude and GPT checked `5093bfe9f5fe930d6e039c7bd857d988b3ca386a`. Both passed all five Check Once Built rows and reproduced prior fixes. GPT found a missing catalog-named model diagnostic and an overlapping sender. Claude reproduced the related generation test failure under load. [REMEDIATION-5.md](REMEDIATION-5.md) records the distinct findings and the older fixture inputs that failed on the integrated split contract.

| Findings | Accepted fixes | Integrated evidence |
|---|---|---|
| Catalog-named Gemini model omitted after preflight | T43, `5e389cb23`, and T45 | The authenticated machine route returns the existing model-unavailable 409 before spawning. Gated and normal restarts each recorded one refusal and a visible pending reason. The model's return allowed one fresh Gemini identity in the same attempt, with the normal replacement adopted. The approved machine fixture command passed 43 checks. |
| Overlapping gated senders under delayed status | T44, `4550b3c05` | One sender holds the launch through its fresh status check and POST. The real fixture recorded 409 then 201 and one process, even after a lost retirement reply. Both independent overlap wrappers passed, as did 215 integrated checks and 16 focused checks across four concurrent processes on one CPU. Uncertain deliveries still support exact replay. |
| Existing machine fixtures omitted the model | T46 | The same test failed on the split branch before its tools assertions and passed at the comparison commit. The eight fixture files now send an explicit Gemini model for their Antigravity cases and keep their original assertions. All 297 machine tests passed under the repository's supervised fixture runner. |

The four adapted independent reproductions and 109 integrated viewer checks passed. The latest source audit found 1,211 references across 19 guide and API files with zero errors. Round 6 began on the integrated candidate.

### Round 6

GPT checked `d8985752f0460f6fb9ee509fbd40c4bdeb54903a`. It passed all five Check Once Built rows and reproduced the named-model and gated sender fixes. It reported six distinct remaining issues after combining the cold-cache test and default catalog-path findings. Claude started on the same commit but returned no verdict after repeated bounded machine reruns. The lead authorized stopping that superseded verifier. This is a failed verifier start and the round is not clean. [REMEDIATION-6.md](REMEDIATION-6.md) retains the exact findings.

| Findings | Accepted fixes | Integrated evidence |
|---|---|---|
| Cold-cache project-key fixture isolation | T47, `e2716d436` | The test uses a scratch catalog binary and pin directory. Discovery does not count as a launch. Five consecutive supervised cold runs passed and preserved the original four-launch and key-isolation checks. |
| Board relay, Kimi status and project-tool warning fixtures | T48, T51 and T52, `b6d6dcf61` | Scratch state avoids the board fixture's unwritable path and open listener. The Kimi status mocks initialize their sign-in state in scratch, and the tool fixtures provide a valid Gemini model and isolated catalog evidence. All 52 supervised checks passed. |
| Saved Gemini aside after confirmed catalog omission | T49 | A successful catalog omission safely retires the original unadmitted ID and exposes Retry in the same pool. An uncertain catalog keeps the exact request, and a completed original is collected first. The named Gemini and third-party variants and lost-receipt recovery passed in the 57-check viewer group. |
| Stop during an aside's first durable save | T50 | Explicit stop is visible before a process can start, and the durable stopped result is returned. The exact process fixture saw zero spawns. The machine group passed 73 checks and both verifier reproductions passed on the integrated worktree. |

The requested Gemini and GPT worker lanes waited for quota. The sub-lead stopped both before dispatch and integrated their fixes in the isolated worktree. No test required the current Google sign-in. The browser waiting-line comparisons from the failed round showed the same three assertions in each browser at comparison `be105cff311f4e3129934264e79c6c69a27b378f` when the display crossed midnight. Those results are baseline evidence for the later full run.

### Round 7

Claude independently passed `1fa9c46d4352116227e3417f2bea8d37a12ee6cb`. The requested GPT verifier routed to the same Claude family and the duplicate was stopped. The independent run passed all five Check Once Built rows, the 107-check restart and planning group, the 73 machine and 57 viewer aside groups, the cold-cache project-key check, all 52 repaired machine fixture checks, and the approved 249 Codex, 43 machine and 219 viewer checks. The delayed-save stop returned `failed` with zero process spawns. The adapted saved-Gemini reproducer observed one POST, one retirement and a same-pool Retry using the new model and the original input. With unknown catalog evidence it kept the old ID.

The exact full run found the branch-specific fixture failures recorded in [REMEDIATION-7.md](REMEDIATION-7.md). T53–T59 update the saved-index browser assertion, check the actual OpenRouter selection entry, supply a valid launch input to the machine version test, and assert the earlier rejection of three invalid synthetic connector configurations. The repaired scope passed 4 browser checks across Chromium and Firefox, 3 viewer Node checks and 15 machine checks. The full installer fixture suite passed 219 installer and 49 bootstrap checks. It verifies versioned initialization, the projected shipped defaults, legacy preservation and real-home isolation. The original installer suite passed 217 installer and 49 bootstrap checks on the comparison commit. The other three focused groups also passed at the comparison commit with their original assertions. Four other waiting-line assertions in each browser failed when a refill crossed midnight. The full-run and comparison errors matched for all eight tests. Round 7 provides no reusable full-run coverage because it had branch-specific failures.

### Round 8

Claude independently passed `29a38d734386173aab83a115048a398fa84c1dbf`. Its four focused reruns passed 4 browser, 3 viewer Node, 15 machine, 219 installer and 49 bootstrap checks. It confirmed that the original fixture assertions were preserved. The requested GPT lane resolved to the same Claude family and the duplicate was stopped. The exact repository run passed all five required scenarios and the repaired fixture checks.

The full browser run exposed a Lessons fixture that seeds a legacy settings shape. Its direct disk write could arrive while the migration held an earlier snapshot. T60 seeds current settings and retains the original Lessons assertions. The controlled reproduction clobbered the seed only with the old shape on the candidate. The 26 focused Lessons browser checks passed with the current shape. The comparison reproduced the waiting-line date failures and the Chromium private-entry poll teardown error. [REMEDIATION-8.md](REMEDIATION-8.md) records the failed commit, summary, evidence and owner.

### Round 9

Claude (verifier-16) independently passed `75d4c7c174cd24fa3d7b061e74809948595c975e`. GPT (verifier-17) checked the same commit and returned FAIL with two gaps. Both verifiers passed all five Check Once Built rows. They also passed the approved 249 Codex, 43 machine and 219 viewer Node checks, the registry check and the 26 Lessons browser checks. Settings, Accounts and Asides passed 392 browser checks, with 8 waiting-line failures that the comparison commit `be105cff3` reproduces.

The sub-lead judged both GPT gaps rare paths and recorded them in Accepted Risks (`verification-9`), so no remediation round was needed:

- **Restart and the machine's bound model.** The hub must have no saved model for a live Antigravity lead, and the user must send a `quota_pool` that contradicts the machine's report. The hub always saves the resolved model at launch. With no explicit pool, the lead stays live and the restart is refused with a reason.
- **Mixed-family alias.** `agy models` would have to label the variants of one alias with different families, which the real CLI never does.

The first full run on `75d4c7c17` had two failures, in files the branch does not change:

- `machine/test/screen.test.js:345` hit ENOENT on its umask output file.
- `viewer/test/app-mockups.spec.js:1377` (Chromium) found no `.mo-title` after Back.

Rerun alone on the same commit, the screen file passed 3 of 3 runs (46 tests each) and the mockups test passed 12 of 12 across both browsers. These failures were not confirmed on main, so they were not counted as baseline. The full run was repeated on the plan-only descendant `5780592dd`, which has the same code:

```text
commit 5780592dd896db1cc464cf11744f10d42ecf9ee5
suite viewer-browser exit 0 seconds 1354
suite viewer-node exit 0 seconds 442
suite machine exit 0 seconds 777
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 88
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 33
```

That full run tested `5780592dd896db1cc464cf11744f10d42ecf9ee5`, and every suite exited 0. Later commits change only plan files.

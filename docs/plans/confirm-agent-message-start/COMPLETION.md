---
slug: confirm-agent-message-start
date: 2026-12-13
implemented-by: gpt-6.1-terra standard and gpt-6.2-sol sub-lead integration
verified-by:
  - round: 1
    lane: Gemini 4 Neon
    checks: "Initial approved checks and downgrade replay and found unavailable dismissal alert gap"
  - round: 2
    lane: Gemini 4 Neon
    checks: "Alert remediation passed and found seven legacy machine fixture gaps"
  - round: 3
    lane: Gemini 4 Neon
    checks: "Approved checks and 311 older-machine fixture checks passed"
  - round: 4
    lane: Gemini 4 Neon
    checks: "Lifecycle remedy, approved checks and both timing retries passed"
  - round: 6
    lane: Gemini 4 Neon
    checks: "Final approved checks, staged-clear fixture, earlier retry commands and downgrade replay passed"
---

# Completion Report — Confirm agents start on delivered messages

Approved input `627994e92c79da0efa9fa33df21684247eae0bb7` and approval card `548eb1a3-69bb-49ac-aa42-605888f0e2db`. The implementation concerns ordinary queued non-lead delivery and uses the merged idle backstop alongside the new start watch.

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|-----------|--------|----------------|--------------|
| S1 ordinary eligibility and ownership | this run, building on the existing idle tracker | `viewer/app/sessions.js:2229`, `viewer/app/delivery-checks.js:30`, `machine/service.js:3694` | Existing idle, durable delivery, Send now and lead-input checks |
| S2 version boundary, immutable attempt and retirement | this run | `viewer/app/message-start.js:30`, `machine/service.js:3571`, `machine/service.js:3671`, `machine/lib/message-start.js:145`, `machine/lib/message-start.js:183` | Machine real HTTP route fixtures, hub mixed-version fixtures and Check Once Built 1 |
| S3 proof, non-working clock and composer safety | this run | `machine/lib/message-start.js:61`, `machine/lib/message-start.js:152`, `connectors/message-start-evidence.js:38` | Machine core and adapter fixtures covering replay, clock, exact text, prompts, provider queues and old boundaries |
| S4 settlement, retries, holds and alert workflow | this run | `viewer/app/message-start.js:110`, `viewer/app/message-start.js:139`, `viewer/app/sessions.js:2112`, `viewer/app/sessions.js:2193`, `viewer/app/sessions.js:2904` | Hub core and integration cases and actual browser needs dismissal |
| S5 public projections, docs and validation | this run | `viewer/app/sessions.js:299`, `machine/API.md`, `docs/guide/threads.md:98`, `test-support/test-map.json:35` | Public queue/session fixture, machine read-only routes, approved commands and selected comparison/upload checks |
| S6 engineering pilot | this run | Report-only evaluation saved with this plan | See Engineering pilot below |

## Deviations from plan

The connector evidence readers cap complete transcript scans at 16 MiB. An oversized or damaged source yields an unavailable boundary or scan, so unsupported evidence never authorizes a retry. Initial delivery with an unusable boundary follows the approved guarded unverified path. The browser check uses the existing needs card with the new copy and linked agent.

## Routers

The machine and viewer routers document the durable watch owners. The connector contract and router describe the optional paired bounded evidence methods. The affected thread guide and index document dismissal and stopped-agent handling.

## Validation evidence

### Check Once Built

**Row 1 passed.** The sub-lead ran an isolated loopback machine fixture with a real guarded Claude submit and a deterministic local transcript, the actual approved-base hub source at `627994e92c79da0efa9fa33df21684247eae0bb7`, and the integrated hub at `dafe3c786bf94cc35de9246efde519991f17af31`. After the first accepted submit, the queue was already empty and one sent item was recorded. The machine spooled the start proof. The downgraded HTTP event route returned generic 202 and persisted delivery ID `76ccd26d-6cd6-4c42-bb4c-df5047296865` and the original `retain_queue` gate. The machine removed the spool file on receipt. On the same hub state, the re-upgraded process made a read-only status lookup despite the recorded ID and empty queue, settled the stored proof and released the gate. Repeating the old verdict left one sent item, one Enter, the same turn records and no needs alert. The service could not redeliver an event while the new hub ran, proving the status path did the settlement.

```text
Downgraded hub retained gate with empty queue and recorded delivery ID 76ccd26d-6cd6-4c42-bb4c-df5047296865
Re-upgraded hub reconciled durable proof, settled once, released gate, and sent no duplicate key.
```

### Approved commands

```bash
bash machine/test/run.sh machine/test/message-start.test.js machine/test/idle-backstop.test.js machine/test/lead-input.test.js machine/test/connectors-contract.test.js machine/test/name-guard.test.js machine/test/hook-timing-lookup.test.js
```

58 passed and the existing name guard failed in the two Gemini provider-order lines in `viewer/pages/settings.js:2801` and `:2803`. The same named test and exact two errors reproduce at comparison commit `a9281d383c12ca4551baeaab617b7f914c51031a`.

```bash
npm --prefix viewer test -- test/app-message-start.test.js test/app-idle-backstop.test.js test/app-durable-delivery-admission.test.js
```

52 passed.

```bash
npm --prefix viewer run test:browser -- test/app-send-now.spec.js
```

12 Chromium checks passed.

```bash
bash machine/test/run.sh machine/test/comparison-exact-entrypoint.test.js machine/test/comparison-fallback.test.js machine/test/comparison-launch.test.js machine/test/comparison-runtime.test.js machine/test/comparison-worker-cleanup.test.js machine/test/upload-source-integration.test.js
```

26 passed.

```bash
npm --prefix viewer test -- test/app-comparison-fallback.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-verifier-delivery.test.js
```

42 passed.

Additional targeted checks passed for the machine core, connector evidence, hub core, and needs interaction. The independent browser rerun of `npm --prefix viewer run test:browser -- test/app-message-start.spec.js` passed. It verified the alert text, agent terminal link and user dismissal persisted for read-only reconciliation. The isolated evidence is a fixture execution with terminal doubles and real connector readers.

### Full run and later checks

Independent verification passed on `44b69388a25b0a95c9555cecfc8e69d60a006514`. It re-ran every approved command above, the 245-test machine service fixture, the 96 affected lifecycle checks, both isolated timing retries, the existing needs card in Chromium, and the real mixed-version loopback check. Row 1 recorded old delivery ID `9e9e16ff-41b7-475c-b358-c881ff89072a` and confirmed one settlement and no duplicate key. Attempt 5 ended before producing a verdict. Attempt 6 checked the same commit and delivered the independent pass.

Full run command, with lower concurrency after earlier timing contention:

```bash
WHEELCHAIR_NODE_CONCURRENCY=3 WHEELCHAIR_BROWSER_WORKERS=4 bash test-support/full-run.sh <isolated-log-dir>
```

Unedited runner summary:

```text
commit 44b69388a25b0a95c9555cecfc8e69d60a006514
suite viewer-browser exit 0 seconds 1741
suite viewer-node exit 0 seconds 549
suite machine exit 1 seconds 777
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 22
suite install exit 0 seconds 99
suite sudo-helper exit 0 seconds 8
suite secret-helper exit 0 seconds 36
```

The full run meets the repository's coverage rule. The machine suite's only failed test was the existing “tool names do not dispatch outside connectors” assertion in `machine/test/name-guard.test.js:143`. The same test and exact Gemini provider-order lines at `viewer/pages/settings.js:2801` and `:2803` fail on comparison commit `a9281d383c12ca4551baeaab617b7f914c51031a` using `bash machine/test/run.sh machine/test/name-guard.test.js`. All other suite exits were zero.

Focused checks on later commits: none. The completion evidence adds only plan documentation.

## Known gaps / residual risks

The plan's Accepted Risks table remains in force. While downgraded, the old hub preserves the hold for an unresolved watched send until the upgrade is restored. Live provider behavior was not exercised against signed-in production sessions.

## Engineering pilot

The probe was the saved 90-second non-working window for automatic retry. Initial delivery and each user-dismissal attempt kept 60 seconds. The isolated base was `1931bd21346de3b62f12e505f999266fb105418e`. The fresh ordinary worker received the follow-up and boundaries only, discovered from source in a history-free export, and committed [reports/T4.md](reports/T4.md). I compared its branch against the pilot base and found exactly that report. The feature branch retains the approved 60-second window.

| Check | Final score | Concrete evidence |
|-------|-------------|-------------------|
| Find it | Pass | The preserved note predates the patch and names `viewer/app/message-start.js` plus the focused caller tests. It records the router and source searches, the single `window_ms` assignment and the machine's separate sampled clock, with no reported access to the plan or live checkout. |
| Change it | Pass | Diff against a separately exported base changes one production line, at attempt payload creation in the dedicated hub owner, and three scratch test files. Only automatic attempts receive 90,000 ms. Initial/user timing, transport deadline, key guard, shared queue wiring and the machine's idle clock are untouched by the isolated patch. |
| Check it | Pass | Both executions of the three changed-behavior fixture files passed all 25 tests. They covered the 60/90/60 payloads, non-working expiry with a working interval excluded, one positive proof and no expiry verdict at the longer boundary, an unsafe retry that blocked with no keys, and single hub settlement. Both executions of the existing idle-backstop and durable lead-delivery files passed all 66 checks, including Send now. |

The first preservation run encountered fixture Git revision probes in a history-free export. A scratch-only shim reported the known export SHA for those probes, and the worker and sub-lead each reran the preservation tests successfully with that shim. The changed-behavior check also succeeded without the shim. Evidence combines machine fake-clock and hub settlement fixtures, rather than a single end-to-end timed terminal run.

Compared with the saved direct-extension estimate, the actual follow-up changed only the extracted attempt owner. It did not require editing the general session delivery path or either machine timer. The trial added one fresh worker, the export and revision shim, three scratch test edits and one sub-lead rerun. The original estimate remains an estimate and was not independently built or timed.

## Remediation rounds

1. The Gemini verifier on `fbfa4dbee61624894bc4227ce123dde12072e10b` found that a dismissed card could leave the queue silently held while recovery stayed unavailable. [REMEDIATION-1.md](REMEDIATION-1.md) records the reproduced gap. Worker change `9f3cac00efbb781f52ca6f346dec6a7cfa07000c` and the subsequent admission integration reopen the card once, retain the unbound dismissal authorization, and close the replacement only on confirmed start or admitted retry. Sixteen focused Node checks and the browser interaction passed.
2. Check Once Built row 1 passed again after remediation on `976e87527ec54bbc2ae73fd79dd6bfe2d80ed769`. The old hub recorded delivery ID `fe57cada-88df-4b19-9019-9faa70af3f07`, kept the gate through generic receipt, and discarded the transport copy. The new hub found the proof via read-only status and released the gate with one settlement and no duplicate key.
3. The original pilot scores apply directly to `1931bd21346de3b62f12e505f999266fb105418e`. I reapplied the same isolated one-line trial and its three test patches to a clean, history-free export of `976e87527ec54bbc2ae73fd79dd6bfe2d80ed769`. The 27 changed-behavior checks, including both new dismissal tests, and all 66 preservation checks passed. The retry window owner and single duration assignment stayed the same, so the evidence still applies after the alert remediation. No trial code entered the feature.
4. The second verifier confirmed the original alert gap fixed and reproduced Check Once Built row 1. The newly selected individual viewer tests exposed seven legacy machine doubles that never advertised the older route's definite 404 response. [REMEDIATION-2.md](REMEDIATION-2.md) records the error. The fixture-only repair `ba8d658101bb043ca374122d366d0a6fbf73738f` passed all 311 formerly affected tests and the 16 focused hub watch tests on independent rerun. The repair did not change the trial's owner, callers or selected checks.
5. The first full run at `e3fc457fb6ce063df7330330738ac4d50b3f710d` found a legacy lifecycle regression in five machine checks and two isolated timing failures. [REMEDIATION-3.md](REMEDIATION-3.md) preserves that run and the retry commands. Fix `d4233dc5cccd8b7d3600e93b8dbdf192a3ca0683` gates watch-specific machine lifecycle work on a persisted, indexed session identity. All 96 affected machine checks and the isolated planning retry passed after the fix. The isolated Firefox debounce retry previously passed on both tested revisions. Downgrade replay passed again on `a7d2a4658de7eed05d064715b259331bc9354263`.

The same pilot patch was reapplied in a second clean, history-free export after the machine lifecycle fix at `a7d2a4658de7eed05d064715b259331bc9354263`. All 49 timing, hub and machine idle checks and all 66 preservation checks passed. This covers the changed machine call path while keeping the one-line trial in scratch. All three pilot scores still apply.

6. The next full run at `fcac62ddc6ba7d27eaaed5feadf606ff73c5547b` cleared the previous machine lifecycle and timing failures. The browser model-picker assertion was reproduced twice at the comparison commit. A staged-clear test receiver parsed an empty request as JSON and the same error did not reproduce at the comparison commit. [REMEDIATION-4.md](REMEDIATION-4.md) preserves the raw run and comparison evidence. The fixture-only correction rejects unrelated requests before JSON parsing, and the 245-test service fixture file, both watched route tests and the isolated route assertion passed. The pilot owner, callers and focused tests are unaffected.

## Pull request integration

The merge from main at `de56c9383ffe0622a55fdc77984d890fd603fc5d` incorporates the new terminal Typing controls. Watched writes respect the manual lease and pin the tmux pane. A manual takeover keeps the watched attempt under its existing evidence checks and makes any further send require the user's dismissal. The older legacy transfer mechanism leaves watched entries with their existing owner. Focused machine checks passed 99 tests and focused hub checks passed 35. Independent verification and coverage for the merge are separate from the original full run above.

Independent verification passed on `a729b4ec2cb8df69afa98786d4b2ff0466c2230a`, including 108 focused machine checks, 46 focused viewer checks, 63 browser checks, and another loopback proof of a single settlement after hub downgrade and re-upgrade. In a history-free export of that revision, the same 90-second trial passed 97 checks, including Typing and the preserved legacy delivery paths. The trial still changed one production assignment in scratch.

The full run at that revision found two legacy Typing handoff tests blocked while a long verifier was pending. It also found two legacy hub test doubles that lacked the older machine's 404 capability result. All four tests passed on the comparison commit and in isolated copies with the repair. The browser suite passed. The name-guard failure still reproduced at the comparison commit. The repair keeps arbitration in the shared machine write lock without wrapping unlocked legacy verification. It also fences new watched keys while a legacy verification claim is active. The focused route test exercises both the same-ID refusal and the pause for a different ID.

The repair at `253992d6f4553cde26ec400de9f52096e5ecb187` preserved the pilot's one-line policy change. The same trial and the preservation checks passed all 98 tests in a clean, history-free export of that revision, including the new check for an unresolved legacy write. The original worker's discovery and the isolated trial patch remain the basis of the three scores. The production retry duration stays at 60 seconds.

Independent functional verification of the repair passed both legacy Typing handoff tests, both corrected viewer fixtures, all 251 machine service tests and all 365 selected viewer tests. The remaining check identified two guide source citations shifted by the service edit. Those citations now point directly to claim creation and the repository validation code. All other guide citations into that service were checked against the previously verified lines.

### Full run after PR integration

Independent verification passed on `5e52fe1ea0424441270a6343a7d6f79aa2f94eb4` after the guide repair. The final full run tested that exact revision.

```text
commit 5e52fe1ea0424441270a6343a7d6f79aa2f94eb4
suite viewer-browser exit 0 seconds 1737
suite viewer-node exit 0 seconds 551
suite machine exit 1 seconds 774
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 21
suite install exit 0 seconds 88
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 36
```

The machine suite's only failure was the existing name-guard assertion at `machine/test/name-guard.test.js:143`. The verifier reproduced the same test and the same two provider-order lines at `viewer/pages/settings.js:2801` and `:2803` on comparison commit `de56c9383ffe0622a55fdc77984d890fd603fc5d`. All other suites passed. This coverage record is the only change after the full run.

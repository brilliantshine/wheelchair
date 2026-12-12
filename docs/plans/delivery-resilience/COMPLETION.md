---
slug: delivery-resilience
date: 2026-12-12
implemented-by: [gpt-6.1-terra, gpt-6.2-sol, claude-sonnet-5-5]
verified-by:
  - round: 1
    lane: claude-opus-5-5
    checks: gpt and claude implementation
  - round: 1
    lane: gpt-6.2-sol
    checks: gpt and claude implementation
  - round: 11
    lane: claude-opus-5-5
    checks: Full verification PASS
  - round: 11
    lane: gpt-6.2-sol
    checks: Full verification PASS
---

# Completion Report — Delivery resilience

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Per-thread spool heads, bounded fair concurrency, retry and immediate slot refill | this run | `machine/service.js:4399` | Machine service tests for ordered spools, blocked A, later B, capped passes and durable retry |
| Absolute five-second background transport budget, including partial replies | pre-existing; integrated this run | `machine/service.js:4532` | Machine service partial-stream timeout; implementation first landed at `893fa5a57` |
| Legacy ownership, same-thread order and authoritative relay receipts | this run; extends pre-existing per-thread pause | `machine/service.js:4399` | Machine legacy input, authenticated ownership, restart, and deduplication fixtures |
| Persist original clear ID after a staged reply; match open, generation and pending permission | this run | `machine/service.js:4532`, `viewer/app/sessions.js:2628` | Machine service and viewer prompt fixtures, including restart/lost reply, wrong prompt and missing open |
| Immediate and queued card ordering; journal relay fairness; original selected verifier transfer | this run; preserves pre-existing transfer | `machine/service.js:4491`, `machine/lib/comparison-runtime.js:128` | Machine comparison, service and lead-input suites; real machine/hub selected capture transfer |
| Durable event intake, exact delivery IDs, async input wake and split admission/settlement | this run; extends pre-existing event receipt wake | `viewer/app/sessions.js:2628`, `viewer/app/sessions.js:1830` | Durable admission/lead delivery, report retry, comparison verifier; real machine/hub fixtures |
| Bounded report transcript lookup and atomic report intake, with text fast path | pre-existing; isolation and regression checks this run | `viewer/app/sessions.js:1143`, `viewer/test/app-report-retry.test.js:73` | Hold A's required lookup while B's event commits; A's report and ID save together once, and a text-bearing completion skips lookup |
| Exact quota evidence, durable pending attribution, startup and final launch fencing, separate background settlement | this run | `viewer/app/quota-pending.js:26`, `viewer/app/quota-pending.js:63`, `viewer/app/usage.js:653` | Durable admission checks for restart, independent pool, older reset/deadline, duplicate intake, stale or unknown generation and dispatch race |
| Keyed queue/roster work and exact positive readiness, with initialization and handoff gates | this run | `viewer/app/sessions.js:3709`, `viewer/app/sessions.js:4243` | Durable admission and comparative two-thread real-service tests; Check Once Built 1 below |
| Remove routine hub-wide scans in delivery hot paths | pre-existing; new duties use the index | `viewer/app/thread-work.js:204`, `viewer/app/threads.js:161`, `viewer/app/project-lead.js:390` | Keyed retry and polling index checks |
| Unrelated ready, retryable event failure, exact replay and ordered queue with attachments | this run | `viewer/test/app-comparison-publication-integration.test.js:247`, `viewer/test/app-comparison-publication-integration.test.js:386` | Real machine and hub, isolated agent/pane doubles; assertions below |
| Queue display, current activity, exact mismatch proof and retry availability | this run | `viewer/app/delivery-status.js:31`, `viewer/app/chat.js:521`, `viewer/pages/thread.js:5173`, `viewer/pages/thread.js:5845` | Polling index plus Chromium and Firefox queue states, running/completed lead and resolved/no-op |
| Exact authenticated retry, stale click, coalescing, current proof and take-back | this run | `viewer/app/retry-delivery.js:7`, `viewer/app/routes.js:1409`, `viewer/app/sessions.js:1905` | Polling index and real-service queue/attachment fixtures; browser action and queue tests |
| Bound launch diagnostics and keep action, identity, elapsed time and outcome private | this run | `machine/service.js:5130`, `viewer/app/launch-admission.js:20`, `viewer/app/sessions.js:1083` | Isolated admission and machine delays; launch integration and machine launch fixtures |
| One authorized launch and durable outcome per binding; safe legacy replay/refusal and caller deadline | this run | `viewer/app/launch-admission.js:51`, `viewer/app/wc.js:15`, `machine/service.js:5130` | Real machine and hub lost reply, one worker and worktree, ended replay, changed binding refusal, old record refusal, expired waiter and CLI deadline |
| Mockups incident comparison and operator recovery | this run | `docs/plans/delivery-resilience/MOCKUPS-RECOVERY.md:1`, `docs/plans/delivery-resilience/reports/T11.md:1` | Reviewed saved timed T2/roster, distinct saved verifier evidence, isolated launch reproduction |

## Deviations from plan

None. The two separately approved transcript and verifier follow-ups remain tracked in PLAN.md. Required report reads keep their existing bounded synchronous behavior and selected report transfers keep their original receipt path.

## Routers

`viewer/AGENTS.md` names the delivery proof and retry modules, durable quota attribution, and launch admission ownership. `viewer/app/API.md` documents the authenticated exact-head retry and its reply. The queue instructions and guide index cover the new status and retry behavior.

## Validation evidence

### Check Once Built

| Row | Result | Evidence |
|-----|--------|----------|
| 1 | Passed | The isolated test holds A's actual hub thread lock from the first queue retry pass. Only after that barrier does it launch a fresh Claude lead in B, verify `first_message === false`, and queue B's first exact input while the B pane remains gated. The proxy acknowledges and drops B's one ready event. An independent integrated run recorded 99 later timer callbacks. A was still held when a real roster read recovered B and B pasted the exact first queued message. The machine ready delivery had left its spool, the proxy saw one ready attempt, and B's queue settled. The intentional pre-roster control reached A's real lock, 167 later ticks and one dropped ready, then failed at B's required recovery assertion. See `viewer/test/app-comparison-publication-integration.test.js:247` and `reports/T5.md`. |

The separate real-machine/real-hub replay check injected a retryable A relay failure. B used the ordinary ready event and pasted its first queued message before A was released. After A committed an event, the proxy discarded its acknowledgment and observed replay with the same ID. Three A inputs pasted once each in order, including the exact staged attachment contents and path. The test waits for the queues and receipts to settle. The prior service event-timeout fixture at `90c8beafb` passed against a simulated ready-event relay and did not exercise either integrated case.

### Focused checks

```text
bash machine/test/run.sh machine/test/service.test.js machine/test/lead-input.test.js machine/test/comparison-launch.test.js machine/test/comparison-worker-results.test.js machine/test/comparison-runtime.test.js
# tests 279
# pass 279
# fail 0

npm --prefix viewer test -- test/app-durable-delivery-admission.test.js test/app-durable-lead-delivery.test.js test/app-comparison-verifier-delivery.test.js test/app-comparison-fallback.test.js test/app-report-retry.test.js
# tests 92
# pass 92
# fail 0

npm --prefix viewer test -- test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-polling-index.test.js
# tests 36
# pass 36
# fail 0

npm --prefix viewer run test:browser -- test/app-threads.spec.js test/app-chat-stability.spec.js
330 passed (7.7m)

python3 -m unittest discover -s secret-helper/test
Ran 36 tests
OK

bash secret-helper/test/install-test.sh
PASS secret-helper installer, renewal, sleep lifecycle, uninstall, and refusals

git diff --check
exit 0
```

The latest managed-generation change `4749cb5f9` addresses a race exposed by the broad viewer run. After a machine paste but before the response, periodic reconciliation could settle a compatibility receipt without the managed turn generation. The four real Codex cases for missed completion, stale generation, lost submit reply, and inferred limits passed on the repaired tree and at the comparison commit `90c8beafbaec339d408874c2dde23b67ce53844a`. The amended stub and follow-up tests wait for their actual recipient and receipt. Those narrow tests also passed. The selected broad-suite failures observed during development were rerun on the comparison commit where relevant; the 50 cases from the first broad run passed there and passed with the adapted fixtures.

The launch fixture's standalone timing trace recorded `hub-admission elapsed_ms=1240 outcome=admitted` for `held-admission`. The separate `slow-machine` attempt recorded `hub-machine-start elapsed_ms=5390 outcome=success` and `machine-start elapsed_ms=5383 outcome=success`. Those latter times include ordinary machine start work and the injected 1.25-second hold. The lost response, expired waiter, terminal rejection and exact replay are independently asserted in the same fixture.

### Full run and later checks

Both independent verifiers passed `a57ab95cc566198d79d46f0e9d58487d086938b2` in pass 11. The authoritative round `2e273dce-d40b-40ef-be67-89b9c0f59075` enrolled Claude's report `9e59a90f-5c24-41d3-8431-6ff33ac58709` and GPT's report `2855261e-ef81-4079-873c-ca4edad1d816` at `delivery-resilience-verify11-checkpoint`. No rare paths were accepted.

Each verifier passed 279 focused machine tests, 93 durable admission and report tests, 40 launch and publication integration and polling tests, 330 Chromium and Firefox delivery cases, and 18 picker-selected idle-backstop tests. The previously failing reviewer fixture passed within that full file. The 13 Pi cases and the named routing, settlement, startup, waiter and launch-deadline regressions also passed.

GPT independently recorded the exact row 1 condition on the checked commit. The first tick acquired A's real lock before B became eligible. B recovered its only dropped ready notice via the real machine roster and pasted the first queued input during A's hold after 99 later ticks. In a separate real-service run, B used normal readiness while A's relay failed. A then committed an event, lost the acknowledgment and replayed the same ID. The hub recognized the duplicate and all three A inputs arrived once in order with the original attachment path and bytes.

The full runner covered the same exact commit. Viewer Node passed all 3,000 tests. The browser suite passed 3,234 tests and skipped 57. The machine suite passed 1,625 tests and skipped two, with the comparison-confirmed failure described below.

```text
commit a57ab95cc566198d79d46f0e9d58487d086938b2
suite viewer-browser exit 0 seconds 1302
suite viewer-node exit 0 seconds 456
suite machine exit 1 seconds 736
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 77
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 35
```

The machine exit is the existing provider-name guard. The narrow command `node --test --test-name-pattern='^tool names do not dispatch outside connectors$' machine/test/name-guard.test.js` on `90c8beafbaec339d408874c2dde23b67ce53844a` failed with the same assertion and the same two Gemini checks at `viewer/pages/settings.js:2801` and `:2803`. All other suites exited zero. Earlier full-run failures, comparisons and repairs are recorded in [Remediation 8](REMEDIATION-8.md), [Remediation 9](REMEDIATION-9.md) and [Remediation 10](REMEDIATION-10.md).

## Known gaps / residual risks

The saved Mockups T2 command failed after 93 seconds and the immediately following two-second roster check succeeded without either remediation worker. The isolated tests identify injected delays and demonstrate exact retry and recovery under a lost reply. Saved data cannot assign the historical delay to one hop. The missing Codex transcript association was separate evidence, with no confirmed causal connection. The established follow-ups own missing transcript extraction, verifier replacement and moving ordinary report reads after acknowledgment. Mockups remains owned by its thread and its existing attempts were preserved.

## Remediation rounds

### Remediation 1

The verifiers rejected `3ed93d9a47205ccc7dd8f23f33fa59b3e6d99358`. The original starter runs above are historical build checks. The branch-only buffered assertion failed five focused repeats before repair. In the same verification pass, the real initialized launch without a ready notice stayed blocked, the expired launch waiter left no hub diagnostic, and the journal arrival and retry token tests exposed timing and random-substring assertions. See [the verbatim findings and repairs](REMEDIATION-1.md).

The initialized fixture now captures the actual first completion, with a private launch instance and exact pane, after an acknowledged and dropped ready. The same first completion can be accepted before the roster arrives. The expired queue waiter produces a single sanitized queue diagnostic and launches no worker. The independent targeted candidate runs passed 5 cross-thread/initialized/admission checks, 3 journal checks, 2 buffered/token checks and 10 adjacent fixture checks. The full and independent rechecks remain pending.

On the integrated remediation, the focused machine command passed 279 tests. The combined two focused viewer commands passed 131 tests and the adjacent fixture recheck passed 11 tests. The later-ready test recorded 99 timer ticks while thread A was still held. Six additional fixture timing cases from the root picker rerun passed after the fixture assertions waited for durable settlement. Their comparison rerun passed all six.

### Remediation 2

The second round checked `f540d559c9a6f5693c0aa74c9171b09e0c1d4fda`. Claude’s report registered. The lead confirmed a Codex startup binding check prevented the GPT report from registering despite two completed session responses. The lead authorized preserving that round and its evidence while opening a fresh Full round. See [the findings, report receipt and repairs](REMEDIATION-2.md).

Commit `c81a61df5d6f4bca0d4ff296b757e642fe12492c` rejects explicitly stale startup completions before they can change the current initial turn. It checks the caller’s absolute deadline under the admission lock, even when a timeout callback has yet to run. The focused machine and viewer runs passed 279 and 132 checks. The independent affected-case reruns passed for idle settlement, consultation polling, and the two cancellation timing cases. The exact real-machine later-ready check recorded 99 subsequent timer ticks with A still held. The independent comparison found the same provider-name guard failure and also reproduced an anchored-reader browser failure at the same assertion. The fresh verification and full coverage are pending.

### Remediation 3

Both verifiers checked `e9394fe79263daf157898ade488cbbffb1e55f01` and passed all 330 browser cases. Their reports were enrolled together. The machine picker reproduced the provider-name guard failure at the comparison commit. The GPT verifier isolated two current startup completions for which a dropped ready notice prevented queue delivery. The direct startup and retired-launch controls passed. See [the finding, both report receipts, and lead decision](REMEDIATION-3.md).

The repair `cb116070714e62c095bccea903d548e8ac5e282f` carries the exact launch identity from the offline hook bridge and from a verified structured completion. The direct, offline bridge and structured startup fixtures each passed with one exact first input. The focused regression runs then passed 279 machine and 133 viewer cases. The independent Full verification and full-suite run are pending.

### Remediation 4

Both verifiers checked `dc48fee805980310d88a189f2501e2ef1047d21e` and passed all 330 browser cases, the held-thread test and the separate real failure and replay test. The checkpoint enrolled both reports. GPT found that a wrong-pane offline event consumed the first completion sequence even though the hub refused it. Claude observed a 33.743-second reviewer launch in one otherwise passing Codex scenario. Its 30-second outer test budget expired. See [the exact findings and repairs](REMEDIATION-4.md).

The repair `308311b4517a92f5782a8db280b13a5e5a4f0d27` keeps the wrong-pane event from advancing the sequence and preserves the current launch's first exact offline completion. The real control cases and the legacy spool checks passed. The full machine and viewer focused groups passed 279 and 133 cases. The Codex fixture passed with a controlled 27-second hold inside its second reviewer start, completing in 42.3 seconds. The cause of the isolated 33.743-second launch remains undetermined.

### Remediation 5

Both verifiers checked `cf75e06cda50055c9dd297de9d1685130d35236d` and passed their 330 browser cases. Claude found three stale guide references. GPT reproduced the live equivalent of the offline pane-sequence problem through the authenticated bridge endpoint. Both reports are in the comparison checkpoint. See [the findings and repairs](REMEDIATION-5.md).

The three source references now point at the original API descriptions. The shared hook guard at `e805f1eb89ffecbe9b593d5559d49b0a286aeaac` ignores a wrong current or future pane before either live or staged completion advances the sequence. Both real bridge routes passed their exact first-input regression. The focused machine and viewer suites passed 279 and 133 cases, and the final integration pair passed. The fresh independent verification and full-suite run are pending.

### Remediation 6

Both verifiers checked `a30e329b09158e4652a5a5625ce16af5fec231d5`. Claude’s report registered. The same startup-binding issue seen in pass 2 held GPT’s report despite a compact restatement. The lead authorized preserving the incomplete roster and continuing with a fresh two-provider Full round. See [the exact findings and recovery decision](REMEDIATION-6.md).

The repaired commit `4fb3649fddef80cb689e66f6d0105bf8bac02bcd` preserves Pi’s legacy unstamped completion path and requires the actual first startup completion before later same-launch copies can affect the initial turn. The real before-roster probe established exact startup proof with sequences arriving in order 2 then 1, then passed the one-input replay test. The integrated focused runs passed 279 machine and 133 viewer tests. The four startup and 13 Pi cases passed, and the two moved route sources were checked against the original code.

### Remediation 7

The seventh round checked `e268e53348c434050cec609d4a74cbc5cb431094`. Both verifiers passed the Spec commands, including all 330 browser cases, and the real two-thread checks. GPT passed. Claude found two load-sensitive assertions in additional viewer coverage. The product still delivered the second legacy input and rejected a new Gemini start while its configured model was absent. See [the two findings, both receipts, and fixture repairs](REMEDIATION-7.md).

The test changes at `ea0a01cff3184bf40572645bd18d30666320c5db` wait for durable legacy queue settlement and a fresh Gemini catalog observation. The pair passed under six concurrent isolated runs. The independent recheck and full-suite run are pending.

### Remediation 8

Both verifiers passed `d8242bf5ae182c4cf191f723dbfba5dd8c5897c0` and the comparison checkpoint enrolled both reports. The starter's first full run found a Chromium timeout in the repository-wide graph fixture. The same case passed in Firefox, in an isolated Chromium rerun, and at the comparison commit with six Chromium workers and overlapping machine checks. The machine suite's name-guard error matched the comparison exactly. See [the full-run summary, comparison and repair](REMEDIATION-8.md).

The geometry fixture starts a separate viewer for each of 77 graphs. Its outer budget is now 120 seconds. The paired Chromium and Firefox rerun and six concurrent Chromium repetitions passed with unchanged graph selection and assertions. Pass 9 and its full run verified this change.

### Remediation 9

Both verifiers passed `d28af235881ddce8b290bd43d99a94d2177e0fd5`. The next full run passed all 3,234 active browser cases, including the graph guard in both browsers. A separate viewer Node test observed a successful machine paste before its queue settlement had been saved. The full suite recorded just that viewer failure and the previously confirmed machine baseline failure. See [the exact full-run outcome, comparison and fixture repair](REMEDIATION-9.md).

The fixture waits for the failed submit to be saved before making its retry succeed. It then waits for the durable queue settlement and still checks the exact single paste and event ID. The full hub test file passed 209 cases with the repair and the unchanged fake machine helper.

### Remediation 10

Both verifiers passed `d4c7a06a63fc819ded56e782efe2a7ceb8a71fdf`. The full run then passed the two previous fixture repairs and all 3,234 active browser cases. Its viewer Node failure arose when the idle reviewer fixture seeded a queue before the original report delivery had settled. A controlled trace showed the original idle wake pasted that queued item before the late completion was sent. See [the full-run outcome, comparison and repair](REMEDIATION-10.md).

The fixture now waits for the exact report paste and the saved lead queue to settle before seeding the reviewer queue. It preserves the checks for a single report, the original turn-end time, retained reviewer input and no extra pastes. The full idle file passed 18 cases and the entire viewer Node suite passed all 3,000 cases with the fixture repair in an isolated checkout.

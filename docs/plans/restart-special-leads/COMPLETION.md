---
slug: restart-special-leads
date: 2026-12-18
implemented-by: "GPT Standard (gpt-6.1-terra, including xhigh retries) and GPT Heavy (gpt-6.2-sol)"
verified-by: []
---

# Completion Report — Restart the personal assistant and project leads

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| S1. Special lead admission | this run | `viewer/app/live-restart.js:141`, `viewer/app/live-restart.js:1967`, `viewer/app/agents.js:209`, `viewer/app/routes.js:107` | T2 admission and settings fixtures, real popup endpoints in T5 |
| S2. Settings and generation boundaries | this run | `viewer/app/live-restart.js:156`, `viewer/app/live-restart.js:690`, `viewer/app/live-restart.js:1316`, `viewer/app/live-restart.js:1644` | T2 assistant disable and project generation changes at stop, launch and adoption, with pooled replay and reconciliation |
| S3. Held input and start guards | this run | `viewer/app/routes.js:1588`, `viewer/app/project-lead.js:189`, `viewer/app/project-lead.js:222` | T7 public routes, exact message receipts, replacement delivery, recovery precedence and retirement fence |
| S4. Settle old follow work and schedules | this run | `viewer/app/live-restart.js:1412`, `viewer/app/project-follow-delivery.js:1173`, `viewer/app/project-follow-delivery.js:246` | T3 receipt cases, authorized save and C1 through the real test machine |
| S5. Preserve open cards and card answers | this run | `viewer/app/threads.js:467`, `viewer/app/threads.js:479`, `viewer/app/threads.js:755` | T5, T6 and T7 stopped and live migration, silent wake, and late unsent, no-effect and consumed receipts |
| S6. Expanded restart context | split off in D13 | Existing context remains at `viewer/app/threads.js:378` | T5 and T6 retain the existing special restart context assertions |
| S7. Adopt ordinary special capabilities | this run | `viewer/app/live-restart.js:511`, `viewer/app/live-restart.js:792`, `viewer/app/live-restart.js:1672`, `viewer/app/sessions.js:716` | T4 native project-lead adoption and actual post-adoption schedule queue |
| S8. Follow delivery waits for adoption | pre-existing delivery guard, this run adds coverage | `viewer/app/sessions.js:1570`, `viewer/app/sessions.js:1631`, `viewer/app/live-restart.js:792` | T4 checks held outgoing and reserved replacement leads, then delivery after adoption and preservation of follows and delegations |
| S9. Native special lead restart | this run | `machine/lib/native/selection.js:35`, `machine/lib/native/selection.js:256`, `machine/lib/native/lead.js:227`, `machine/lib/native/runner.js:84` | T1 real machine stop before replacement selection for both special kinds, T2 native and tmux hub transport |
| S10. Chat popup | this run | `viewer/app/routes.js:1808`, `viewer/pages/assistant-popup.js:1212`, `viewer/pages/assistant-popup.js:1391` | T5 Chromium and Firefox confirmation, refusal, retry identity, pending queue notice and independent polling, with HTTP endpoint contract |
| S11. Agents view | pre-existing control, this run supplies eligibility | `viewer/pages/agents.js:565`, `viewer/app/agents.js:209` | T2 fresh special eligibility and normal rows, T5 Agents API checks |
| S12. User guide | this run | `docs/guide/agents-and-models.md:13`, `docs/guide/README.md` | T5 scout confirmed guide scope and sources, followed by an integrated line remap |

## Deviations from plan

The popup reads the public restart state through an uncached thread endpoint, as agreed during implementation. The polling request runs independently of chat. D13 and the locked Deferred rows retain their approved scope.

## Routers

Existing routers already cover the touched files. Ownership stays within their existing directories.

## Validation evidence

| Task | Trusted tested revision | Result |
|---|---|---|
| T1 | `ee272d505520daaaf87fde0485549e2e7388e2af` | Machine native suite. 105 passed and one optional bwrap case skipped. |
| T2 | `8b149f9bdb0fd3abf50df1f5283dd3a4a6e15634` | 97 passed. |
| T3 | `4ee7e4e7df3a2f2c5f19ccb4afff06640f60085f` | 98 passed, including C1. |
| T4 | `872c0ff6df0444c9271d13717beddfaa2b2057fa` | 160 passed. |
| T5 | `c25548705dec297070851d6371d2c28bb9fecfeb` and `988f1393bceade85caea0907357e35bcfb7cdc31` | 61 Node and 116 Chromium/Firefox passes. The two fixture-only corrections passed four focused Chromium/Firefox cases. A Chromium capture was taken from the accepted candidate. |
| T6 | `3cc2d34adcc4a3320c35127fdf420e32e3ce43fb` | 205 passed. |
| T7 | `26db482f5ea3b93eb6884b94c7687eb6da8dda80` | 227 passed. |

Commands, fixtures and evidence are in the corresponding `reports/T*.md` files. The trusted coordinator ran the runtime gates after the native worker sandboxes could not start their wrappers.

### Check Once Built

**C1 — PASS** on integrated code revision `53b2dcfe223c2943eb00ab198861545cf39c6504`. The fixture submits a due scheduled item through the real project-lead delivery queue, confirms the run is active, invokes the real restart and confirms the machine stop. It checks for exactly one stopped outcome and verifies the item was pasted once, including after adoption and a later delivery pass.

```text
$ npm --prefix viewer test -- --test-name-pattern='^C1 ' test/app-project-schedule-e2e.test.js
ok 1 - C1 live restart settles a scheduled run once without sending it to the replacement
# tests 1
# pass 1
# fail 0
# skipped 0
```

C1 also passed after the popup remediation on integrated revision `3051e484e092199df0cbcc6b5da2752f4ad8ec13`. The same targeted command reported one pass, zero failures and zero skips.

### Corrected integrated source checks

The trusted lane tested source revision `960e83463c951d4364a7f0829625273c31dd5be1` after R1. The integrated tree differs from it only in plan documents and guide citations.

```text
$ npm --prefix viewer test -- test/app-live-restart.test.js test/app-restart-queue.test.js test/app-native-special.test.js test/assistant.test.js test/project-lead.test.js test/app-follow-up-recovery.test.js test/app-agents.test.js test/app-durable-lead-delivery.test.js test/app-restart-routing.test.js test/app-project-schedule-delivery.test.js test/app-project-follow-delivery.test.js test/app-project-schedule-e2e.test.js
exit 0
# tests 479
# pass 479
# fail 0
# skipped 0

$ bash machine/test/run.sh machine/test/native-providers.test.js machine/test/native-runner.test.js
exit 0
# tests 106
# pass 105
# fail 0
# skipped 1

$ npm --prefix viewer run test:browser -- app-views.spec.js app-send-now.spec.js app-assistant-popup.spec.js app-project-lead.spec.js
exit 0
30 skipped
454 passed (11.9m)
```

The focused C1 rerun also passed on the integrated build, as recorded above.

### Full run and later checks

The lead owns the whole-suite full run before pushing, per the build brief. Full independent runtime verification is blocked by the verifier environment. See Attempt 3.

## Known gaps / residual risks

The approved Accepted Risks and Deferred rows remain in PLAN.md. The optional bwrap case skipped in the targeted machine gate also skipped on the pre-build baseline.

## Remediation rounds

### Attempt 1

The integrated command on `be46da5a68aae30bc14c146e11a47049c429b5f1` passed 479 viewer Node tests and 105 native machine tests with one optional bwrap skip. Its four browser specs reported 452 passed, 30 skipped and two failures. The same stopped-recovery assertion at `viewer/test/app-project-lead.spec.js:590` failed in Chromium and Firefox. Its focused check passed in each engine on comparison commit `7eca611c3bcbddebe0944bc399a0f09647589c06`.

R1 separated the live restart region from the stopped banner and kept the existing recovery assertion. See `REMEDIATION-1.md` and `reports/R1.md`. The code revision `960e83463c951d4364a7f0829625273c31dd5be1` passed both focused recovery checks and 116 popup browser checks. An exact diff confirmed that only plan records and guide citations differ between this tested source tree and the integrated remediation tree.

The selected verifier report for the superseded revision independently confirmed the stopped-banner code finding and reported `VERDICT: BLOCKED` for runtime checks. Its Node, npm and Playwright prerequisites were present, but the sandbox could not create the required test scratch directory and returned `EROFS` from `test-support/run-dir.js:147`. Its report does not count as a pass on either revision. The trusted targeted runs on the corrected source are recorded above.

### Attempt 2

An independent verifier reviewed `aed4047a0199f3873cefc9f77323fec03b476d6f`. Its writable scratch probe let it run the live restart, restart queue, Agents, restart routing, native selection and machine name-guard checks. Its program could not start fixture loopback listeners or Git subprocesses, so its C1 and browser tests could not reach their assertions. The native runner fixtures also encountered a read-only temporary directory and runner evidence timeouts. Independent runtime verification remains blocked.

The review found an S5 gap. An ordinary late native `no_effect` receipt can send the hub through terminal receipt finalization, which the native machine route rejects. The verifier exercised the production receipt formatter and hub reconciler and observed the card answer remaining on the stopped lead, with replacement delivery blocked. The existing fixture uses the terminal finalization contract. This finding was sent to the lead for disposition. The trusted targeted test results above predate this finding.

R2 closed the required S5 gap. Machine finalization now validates the old native session instance and pane generation before reading the exact receipt. A refusal in that launch's journal is terminal and returns `unsent`; accepted or pending evidence keeps its existing disposition. The integrated regression uses the production native machine handler and retained journal, and checks that a refused card answer transfers once while accepted, uncertain and missing old receipts cause no resend.

Trusted validation on accepted worker revision `40bfd9a848d48d2882bb35f78dd20e626453b092` passed all 77 targeted viewer tests and 106 targeted machine tests with the baseline optional bwrap skip. See `REMEDIATION-2.md` and `reports/R2.md`. The corrected integrated results are recorded below.

### Attempt 3

The independent report at `ad965dc658228c710a3b3ded3014795b348f4402` found no further product gaps in S1–S5 or S7–S12. Both focused R2 regressions passed independently, including four native receipt outcomes in the viewer fixture. Additional standalone checks passed for live restart (80), restart queue (14), Agents (22), restart routing (22), native providers (29) and machine name guards (2).

The report was `VERDICT: BLOCKED` for the full independent runtime gate. The runtime denied fixture Git and Node subprocesses with `EPERM`, and denied loopback listeners with `listen EPERM: operation not permitted 127.0.0.1`. C1 and the Chromium and Firefox stopped-recovery checks could not reach their assertions in that runtime. The native runner suite also hit a read-only `/tmp` and runner evidence timeouts. These setup errors are recorded separately from trusted runs. The requested alternate verifier provider fell back to GPT.

### Final trusted targeted reruns

The integrated source at `ad965dc658228c710a3b3ded3014795b348f4402` passed all 484 viewer Node tests in the targeted command above, and 106 machine tests with the baseline optional bwrap skip. The focused C1 command passed again. It ran the real scheduling and restart paths through the machine fixture, observed one stopped outcome and observed one paste across adoption and a later delivery pass.

The combined four-spec browser command reported 453 passed, 30 skipped and one failure at `viewer/test/app-send-now.spec.js:643`. In Firefox the helper approval title stayed empty after reload for five seconds. The failing test stubs the native review route and does not use the changed receipt endpoint. The exact check passed three consecutive runs on the integrated source and three on the pre-build comparison `7eca611c3bcbddebe0944bc399a0f09647589c06`. The entire affected `app-send-now.spec.js` reran successfully in both engines with 46 passes. The single failure remains recorded as an intermittent timeout.

All source work is merged, zero new rare paths were accepted and the plan remains at `status: verifying`. The unresolved gate is the independent verifier's ability to run the browser and C1 fixtures. The lead owns the separate whole-suite pre-push run.

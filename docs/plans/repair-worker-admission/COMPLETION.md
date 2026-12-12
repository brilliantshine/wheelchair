---
slug: repair-worker-admission
date: 2026-12-12
implemented-by: [Standard GPT gpt-6.1-terra, Heavy GPT gpt-6.2-sol]
verified-by:
  - round: 1
    lane: Gemini gemini-4-neon
    checks: Standard and Heavy GPT implementation
---

# Completion Report — Let repair workers start during Full verification

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| §1 Authenticated machine evidence from the committed primary plan | this run | `machine/lib/comparison-runtime.js:202`, `machine/lib/build-progress.js:11` | Authenticated machine HTTP and real Git fixture |
| §1 Current stage selection and durable refusal of an undispatched wait | this run | `viewer/app/sessions.js:869`, `viewer/app/sessions.js:956` | Build-to-Verify HTTP tests and the focused viewer suite |
| §1 Confirmed exact replay, replacement ownership and report binding | this run | `viewer/app/sessions.js:3468`, `viewer/app/sessions.js:3524` | Dropped-reply and successor HTTP tests |
| §1 Pending repair row and task ID before dispatch | this run | `protocol/app/sub-lead.md:192`, `protocol/app/sub-lead.md:448` | Protocol suite and normal HTTP workflow |
| §2 Normal HTTP launch and negative controls | this run | `viewer/test/app-comparison-launch-integration.test.js:65`, `:163`, `:241`, `:298` | Old-gate reproduction and integrated HTTP run |
| §3 Mockups T2/T3 resume | this run | `docs/plans/repair-worker-admission/MOCKUPS-RESUME.md:5` | Compared with the committed Mockups plan, remediation record and sub-lead retry rules |

## Deviations from plan

None. The HTTP fixture doubles the machine evidence route around committed Git evidence. The machine suite separately tests the real authenticated route. A caller whose session ended receives the existing 403 request refusal. Its stopped reservation still records a terminal 409 for launch reconciliation.

## Routers

No file ownership moved. `machine/API.md` describes the authenticated evidence route.

## Validation evidence

The old-gate run gave HTTP 409 with detail `worker task is not active` after a pending T3 row had been committed and Verify was pinned. The initial worker ran the happy path before adding the lost-response fixture. The sub-lead reran the partial HTTP fixture against the old gate and again observed 409 in place of the simulated unanswered start. The same fixture passed all 8 tests on the revised hub before the expanded cases landed. `docs/plans/repair-worker-admission/reports/T3.md` preserves the old failure and continuation evidence.

The plan has no Check Once Built rows. The Mockups runbook was compared with `wc/4d7c0ee02ff3:docs/plans/mockups-popup/PLAN.md` and `REMEDIATION-1.md`. All launch tests ran in isolated fixtures.

Machine Spec command on the integrated production branch

```text
bash machine/test/run.sh machine/test/service.test.js machine/test/comparison-authority.test.js machine/test/comparison-exact-entrypoint.test.js machine/test/comparison-fallback.test.js machine/test/comparison-launch.test.js machine/test/comparison-runtime.test.js machine/test/comparison-worker-cleanup.test.js machine/test/upload-source-integration.test.js
exit 0
1..270
# tests 270
# suites 0
# pass 270
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 100346.312794
```

Viewer Spec command against the integrated production revision and final fixture

```text
npm --prefix viewer test -- test/app-comparisons.test.js test/app-comparison-results.test.js test/app-comparison-rounds.test.js test/app-comparison-delivery.test.js test/app-comparison-fallback.test.js test/app-comparison-launch.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-verifier-delivery.test.js test/app-comparison-workflow.test.js test/app-comparison-workflow-integration.test.js test/protocol-rules.test.js
exit 0
1..154
# tests 158
# suites 0
# pass 158
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 44381.555159
```

HTTP regression rerun after the worker branch merged

```text
npm --prefix viewer test -- test/app-comparison-launch-integration.test.js
exit 0
1..13
# tests 17
# suites 0
# pass 17
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 41387.048309
```

### Full run and later checks

Pending a passing independent check of the corrected revision.

## Known gaps / residual risks

The approved dependent follow-up owns saved interrupted dispatch recovery. The separate missing-verifier-report recovery remains with its own thread.

## Remediation rounds

### Round 1

Gemini 4 Neon independently checked `880885bec3697b66437abafff5308bc32a664c3e` against comparison and picker base `817b2a06172ddcd3dc5cc12c97fcacbe142345cd`. The viewer Spec checks passed 158 tests and the machine Spec checks passed 270 tests. The sole gap was the required guide reference remap in [REMEDIATION-1.md](REMEDIATION-1.md). The verifier report was enrolled in comparison cohort `43bd2704-e8b7-485e-937a-d0e45195ab47`.

The deployed hub refused the T5 remediation worker with the same admission error this build fixes. The lead authorized the sub-lead to correct only the citations directly. The remap checked 39 references and updated 19 in five guide files. The guide diff passed `git diff --check` and matched the isolated scratch copy. [Remediation evidence](REMEDIATION-1.md).

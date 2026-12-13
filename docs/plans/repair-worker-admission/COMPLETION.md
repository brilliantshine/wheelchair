---
slug: repair-worker-admission
date: 2026-12-12
implemented-by: [Standard GPT gpt-6.1-terra, Heavy GPT gpt-6.2-sol]
verified-by:
  - round: 1
    lane: Gemini gemini-4-neon
    checks: Standard and Heavy GPT implementation
  - round: 2
    lane: Gemini gemini-4-neon
    checks: Standard and Heavy GPT implementation and the direct guide citation correction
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

The repository Full run covers the same commit as the independent verifier.

```text
commit dca3f67edd431dc2cf5ae16a9f4e8579bcaffc2d
suite viewer-browser exit 0 seconds 1371
suite viewer-node exit 0 seconds 468
suite machine exit 1 seconds 740
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 82
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 35
```

The machine suite hit one existing failure in `machine/test/name-guard.test.js`. The same test at the comparison commit reported the identical assertion and offending lines. This meets the repository rule for Full-run coverage.

```text
comparison commit 817b2a06172ddcd3dc5cc12c97fcacbe142345cd
bash machine/test/run.sh machine/test/name-guard.test.js
exit 1
Same case and error as the machine suite: tool names do not dispatch outside connectors
    Expected values to be strictly deep-equal:
    + actual - expected

    + [
    +   "viewer/pages/settings.js:2801: if (thirdPartyIndex !== -1 && providers.some(([p]) => p === 'gemini')) {",
    +   "viewer/pages/settings.js:2803: const geminiIndex = providers.findIndex(([p]) => p === 'gemini');"
    + ]
    - []
```

Focused checks on later commits: none.

### PR #375 merge verification

After merging main at `fc532eff358d02fdf8fa0a01b0646f2e673f2a4a`, independent verification passed 174 viewer tests, 276 machine Spec tests and 20 comparison custody tests on `39c53282f9da0162d4f337f88136f7ffeca205be`. It checked both authenticated routes, the combined HTTP fixture, the Mockups resume instructions and the shifted guide citations.

```text
commit 39c53282f9da0162d4f337f88136f7ffeca205be
suite viewer-browser exit 0 seconds 1372
suite viewer-node exit 0 seconds 461
suite machine exit 1 seconds 738
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 76
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

The sole machine failure was `machine/test/name-guard.test.js` (tool names do not dispatch outside connectors). Running that test from a clean export of the comparison commit produced the same assertion and the same two `viewer/pages/settings.js` lines, 2801 and 2803. The full-run log directory contains the comparison output and `baseline.txt`.

## Known gaps / residual risks

The approved dependent follow-up owns saved interrupted dispatch recovery. The separate missing-verifier-report recovery remains with its own thread.

## Remediation rounds

### Round 1

Gemini 4 Neon independently checked `880885bec3697b66437abafff5308bc32a664c3e` against comparison and picker base `817b2a06172ddcd3dc5cc12c97fcacbe142345cd`. The viewer Spec checks passed 158 tests and the machine Spec checks passed 270 tests. The sole gap was the required guide reference remap in [REMEDIATION-1.md](REMEDIATION-1.md). The verifier report was enrolled in comparison cohort `43bd2704-e8b7-485e-937a-d0e45195ab47`.

The deployed hub refused the T5 remediation worker with the same admission error this build fixes. The lead authorized the sub-lead to correct only the citations directly. The remap checked 39 references and updated 19 in five guide files. The guide diff passed `git diff --check` and matched the isolated scratch copy. [Remediation evidence](REMEDIATION-1.md).

### Round 2

Gemini 4 Neon returned PASS on `dca3f67edd431dc2cf5ae16a9f4e8579bcaffc2d`. Its comparison base was `817b2a06172ddcd3dc5cc12c97fcacbe142345cd` and its picker base was `880885bec3697b66437abafff5308bc32a664c3e`. The Spec viewer and machine commands passed 158 and 270 tests, respectively. The verifier confirmed the 19 citation remaps and found no remaining shifted references from changed source files. There were no gaps or accepted rare paths. The report was enrolled in comparison cohort `79806c49-936b-4e66-a197-7be58a6e6e64`.

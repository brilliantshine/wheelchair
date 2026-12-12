---
slug: verifier-report-recovery
date: 2026-12-12
implemented-by: "GPT Standard and Heavy workers, with GPT sub-lead integration"
verified-by:
  - round: 1
    lane: "Claude Opus 5.5"
    checks: "GPT implementation"
  - round: 2
    lane: "Gemini 4 Neon"
    checks: "GPT implementation and Stop custody remediation"
  - round: 3
    lane: "Gemini 4 Neon"
    checks: "Legacy activity remediation and integrated main merge"
  - round: 4
    lane: "Gemini 4 Neon"
    checks: "Final integrated candidate, ordinary event intake, Spec, picker and C1/C2"
---

# Completion Report — Recover missing verifier reports

The implementation is checked against approval `cca0f1cd-284c-4681-851d-b39e6cbba023` and Spec revision `2b6b1542c83b5067677eebee256591c0587977df`.

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|-----------|--------|----------------|--------------|
| Durable event admission and independent selected-report transport | pre-existing | Parent merge `3d1468b56d4ab647385bb3dcd81356e73c4acefa` | Spec machine and viewer commands |
| Legacy first bind and bound unreadability retain original Stop custody | this run | `machine/service.js:4834`, `connectors/codex/original-turn.js:22` | Isolated legacy verifier Stop restart fixture in `machine/test/service.test.js` |
| First eligible staged or direct Stop owns one reservation | this run | `machine/service.js:4834`, `machine/lib/verifier-report-lookup.js:72` | Same fixture, older staged original and competing direct and raw Stops |
| Separate exhausted observation and retained exact recovery | this run | `machine/lib/verifier-report-lookup.js:113`, `viewer/app/report-lookup.js:21` | Legacy Stop exhaustion, hub observation, expiry and C2 fixtures |
| Acknowledgement before external extraction and shared work identity | this run | `viewer/app/hub.js:386`, `viewer/app/report-lookup.js:47`, `machine/API.md:384` | Verifier-delivery fixture and C2 restart |
| Match the original turn in the raw provider source | this run | `connectors/codex/original-turn.js:77`, `machine/lib/verifier-report-lookup.js:191` | Restored original plus later assistant answer, wrong scope and incomplete evidence fixtures |
| Select and transfer one result for the original identity | this run | `viewer/app/sessions.js:1228`, `viewer/app/comparison-workflow.js:94`, `viewer/app/sessions.js:4409` | Verifier-delivery, workflow, machine custody and C2 receipt assertions |
| Safe current build status and exact historical reconciliation | this run | `viewer/app/comparison-recovery.js:94`, `viewer/app/comparison-recovery.js:177` | Private status and exact request fixtures, C2 owner read |
| Capture preservation and the exact authorized stop | this run | `machine/lib/verifier-recovery-custody.js:48`, `machine/lib/archive-confirmed.js:267`, `machine/service.js:3900` | C1 and the authenticated machine recovery stop fixture |
| Same-owner explicit slot replacement | this run | `viewer/app/comparison-replacement.js:22`, `machine/service.js:1677` | Comparison launch, fallback and authenticated machine recovery tests |
| Fresh cohort after a build-owner handoff | this run | `viewer/app/comparison-recovery.js:141`, `viewer/app/sessions.js:4387` | C2 starts a fresh round, retires the old attempt and checks that the new roster stays intact |
| Historical settlement and exact private report access | this run | `viewer/app/comparison-workflow.js:81`, `viewer/app/sessions.js:1156`, `viewer/app/comparison-recovery.js:172`, `viewer/app/chat-comparisons.js:15` | Historical pending receipt, owner and request identity fixtures, and C2 public projection check |
| Durable reserved launch, refusal and exact retirement | this run | `viewer/app/sessions.js:3554`, `machine/lib/verifier-launch-gate.js:31`, `machine/lib/verifier-replacement.js:58` | Machine launch gate and authenticated replacement restart fixtures |
| Early completion and unresolved evidence before the launch receipt | this run | `viewer/app/sessions.js:2670`, `viewer/app/sessions.js:3507` | Authenticated HTTP replacement fixtures with both event orders and an observation-only case |
| Owner runbook, canonical verification workflow and guide | this run | `MOCKUPS-RECOVERY.md`, `protocol/app/sub-lead.md:485`, `docs/guide/review-and-verification.md:37` | Protocol-rules test and source references verified against the implementation |

## Deviations from plan

The user choices are carried through the existing private session list and normal round authorization. The Mockups owner runbook uses the saved incident times and roster clues. Its historical cause remains open.

## Routers

The machine and viewer routers name the private lookup, custody and replacement modules. The Codex connector contract documents the exact source observation and original-turn reader. The guide source references were remapped against the comparison base as code moved.

## Validation evidence

| Gate | Result |
|------|--------|
| Spec machine command | Exit 0. 283 passed. |
| Spec viewer command | Exit 0. 127 passed before adding two more HTTP staging order cases. |
| Subsequent HTTP staging order checks | Exit 0. Three passed, completion first, observation first and observation only. |
| `git diff --check` | Exit 0. |
| Implementation test picker | Exit 0 against `3d1468b56d4ab647385bb3dcd81356e73c4acefa`. It selected the whole viewer Node and browser, machine, test-support, sensitivity, Codex, installer, sudo-helper and secret-helper suites, covered by the Full runner. |
| Earlier graph browser check on the integrated documentation | Exit 0. 122 passed in Chromium and Firefox. |

### Check Once Built

Command

```bash
node --test --test-name-pattern='C1 Confirm Archive|C2 the original' machine/test/comparison-exact-entrypoint.test.js viewer/test/app-comparison-workflow-integration.test.js
```

```text
ok 1 - C1 Confirm Archive keeps unjournaled upload and screen sources across machine restart
ok 2 - C2 the original source returns after fresh round and cleanup and settles one private historical receipt
# tests 2
# pass 2
# fail 0
```

- **C1**. The actual authenticated Confirm Archive API returned pending custody before and after a machine restart. The original unjournaled upload and screen files remained readable while custody was pending. After both private copies were confirmed, Archive could remove the original locations. The fixture verified the bytes of both retained copies.
- **C2**. The isolated hub accepted an unresolved observation without advancing the verifier turn, then opened a fresh round and received an ordinary abandonment receipt for the old attempt. The old on-disk source was restored with the original answer and a later unrelated answer. After a hub restart, the background lookup produced one private historical registration and one matching machine journal receipt. Repeated authorized reads returned the same report. The fresh eligible roster stayed identical and public chat omitted the report handle and lookup work.

### Full run and later checks

Independent round 2 passed at `db8c20f347b7db11aa789ca6b1b571048e93cb9e`. Its Spec commands passed 283 machine and 129 viewer tests, and C1 and C2 passed. The subsequent Full run caught the viewer activity regression documented in [Remediation 2](REMEDIATION-2.md) and was stopped. Independent round 3 passed on the integrated merge at `4fbcac416d26eef71d00537182a2ac573e8973e2` with the same Spec and carried-check results. Its Full run caught a distinct ordinary event receipt error and was stopped for [Remediation 3](REMEDIATION-3.md). Neither stopped run supplies coverage.

Independent round 4 passed at `7d5d7db833ada891eb24eae3ddc4703a16713a44` against comparison commit `817b2a06172ddcd3dc5cc12c97fcacbe142345cd`. The approved Spec and carried checks match revision `2b6b1542c83b5067677eebee256591c0587977df`.

| Final independent check | Result |
|-------------------------|--------|
| Literal machine Spec command | Exit 0. All 283 tests passed. |
| Literal viewer Spec command | Exit 0. All 129 tests passed. |
| C1 and C2 | Exit 0. Both fixtures passed on the exact integrated commit. |
| Previous Full viewer Node failures | Exit 0. All four targeted retries passed. All four also passed in the final Full viewer Node suite. |
| Picker from `4fbcac416d26eef71d00537182a2ac573e8973e2` | Selected 116 viewer Node files and five machine files. With Spec overlaps counted once, 2,434 of 2,435 additional viewer tests and 46 of 47 additional machine tests passed. The verifier reproduced the queued child answer timeout and connector name guard failure on the comparison commit with identical errors. |

Full runner command used `WHEELCHAIR_NODE_CONCURRENCY=2 WHEELCHAIR_BROWSER_WORKERS=3 bash test-support/full-run.sh <scratch-log-dir>`. The complete unedited summary follows.

```text
commit 7d5d7db833ada891eb24eae3ddc4703a16713a44
suite viewer-browser exit 1 seconds 2239
suite viewer-node exit 0 seconds 777
suite machine exit 1 seconds 1030
suite test-support exit 0 seconds 84
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 22
suite install exit 0 seconds 83
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 36
```

The Full coverage rule is satisfied. All nine suites completed. The raw runner exit was 1 and its three failures were reproduced at comparison commit `817b2a06172ddcd3dc5cc12c97fcacbe142345cd` with the same tests and errors.

| Full failure | Same error on the comparison commit |
|--------------|-------------------------------------|
| `machine/test/name-guard.test.js:143`, tool names do not dispatch outside connectors | `node --test machine/test/name-guard.test.js` returned exit 1 on both revisions. The deep-equality failure lists the two Gemini dispatch literals in `viewer/pages/settings.js:2801` and `:2803` on both. |
| Chromium `viewer/test/app-terminal-controls.spec.js:295`, model picker shows scoped Back that sends only Escape with the exact picker identity | The assertion at line 325 expected `only accepts Back` in `.tv-guidance` and received an empty string after 5,000 ms. The exact assertion failed on both revisions when the mocked Escape response finished after key evaluation and before the assertion read the guidance. |
| Chromium `viewer/test/app-views.spec.js:1435`, discovery refresh rejects superseded results and retries failures | The assertion at line 1467 expected `retry` in `#side-projects` after 5,000 ms and still saw the same `fresh` sidebar text on both revisions. The exact assertion failed when the mocked error response finished after the test advanced its retry clock. |

The comparison commit's uninstrumented Chromium suite passed with 1,753 tests and 27 skips. For the two intermittent assertions, a temporary Playwright preload ordered the existing mocked replies on both revisions. Both tested files and all product sources stayed byte-identical to their revisions. The selector, expected text, received text, timeout and assertion location match the original Full failures. The raw summary, test logs, baseline outputs and timing probe are retained in `/tmp/verifier-report-recovery.sIlTMOoV`.

## Known gaps / residual risks

The exact state of the live Mockups build and what caused the original resend association to be lost remain unverified. The ordinary report follow-up has no matching local or remote branch by thread ID at integration. It can build on the private work identity and wire contract in `machine/API.md`.

## Remediation rounds

Independent pass 1 checked `30caaab42a0b47be43c38b8eaeffadcbace82e1e` and found one must-fix gap. The exact machine and viewer commands passed 283 and 129 tests. C1 and C2 passed. The Stop fixture now reproduces loss of raw-spool custody during compaction, then covers a pane generation change, a stopped verifier and machine restart. The repaired machine retains the exact original before exhaustion and stages a separate unresolved observation before releasing the raw event. The original lookup still recovers its exact report. See [Remediation 1](REMEDIATION-1.md).

The stopped-verifier fixture failed against the pre-fix code at the original spool-file assertion. After remediation, the two legacy verifier Stop checks and the independent C1/C2 fixture rerun each passed two tests with exit 0.

Full verification exposed an ordinary compatibility failure. A legacy lead row without a connector label threw during turn closure. The same test passed in isolation at the comparison commit. The repair scopes lookup eligibility to an unstructured completion for an existing comparison verifier registration and a registered connector with the managed-turn capability. The existing activity and verifier delivery tests passed together, and C1 and C2 passed again.

On the next Full attempt, the new eager hub authentication introduced a redundant thread load on ordinary events. The repair restores ordinary lock and receipt handling and resolves named machine authority after the normal thread load, before any private recovery event or launch evidence is processed. The focused gate passed the usage receipt test, Codex case 6, stopped-Restart initialization and queued child answer. C1 and C2 passed in the same receipt-focused rerun.

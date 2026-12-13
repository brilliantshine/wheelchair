# Verification 6 remediation

Both verifiers checked `a30e329b09158e4652a5a5625ce16af5fec231d5`. Both machine and viewer Spec runs passed, including all 330 browser cases per verifier. Claude registered FAIL under receipt `5cdc398f-df07-4fe8-9eec-6e4629bac4c3`. GPT reported FAIL twice in its session. The same Codex startup binding check seen in pass 2 prevented its report from registering. Round `30613223-e115-4cb7-a160-6115e395f3fc` remains uncheckpointed. The lead authorized preserving that evidence and opening a fresh Full round in message `2f3fdcee-e468-4d9e-b301-c9c7b484ef87`. The comparison is `90c8beafbaec339d408874c2dde23b67ce53844a`.

## Findings

### Claude Opus 5.5

GAP: repo law CONTRIBUTING.md:43 — Two guide `Source:` references were left pointing at the wrong lines. Commit `a42eb8c2c` ("Split ordinary submit transport and wire exact queue retries") added the `retry-delivery` route to `viewer/app/routes.js`, which moved the stub-context, `PUT stub` and `open` handlers down 29 lines. Pass 5's R1 fixed only the three API.md anchors, so these two still cite the old lines. — `docs/guide/stubs.md:49` and `docs/guide/projects-and-tools.md:53` both cite `viewer/app/routes.js:1407-1441`. Those lines now begin with `return send(response, 202, result);` and the `retry-delivery` route. `diff <(git show 90c8beafb:viewer/app/routes.js | sed -n 1407,1441p) <(sed -n 1436,1470p viewer/app/routes.js)` shows no difference, so the correct range is now `1436-1470`.

### GPT-6.2 Sol session transcript

GAP: Spec 2, initialized Claude recovery — One genuine Stop through the authenticated live bridge produced completion sequences 2 and 1 under the same source ID. With ready dropped and roster recovery still pending, the hub persisted both events but saved no startup proof. Two subsequent roster reads confirmed the exact launch and pane were ready. The first input stayed queued with zero pastes. The direct-only and offline controls each persisted one sequence-1 completion and pasted the exact input once after readiness matched. Live reproduction · Direct-only control · Offline control

GAP: Picker validation, Pi hook fixtures — Five cases in machine/test/pi-turns.test.js failed on the candidate with the verifier’s inherited account and pane variables. The unchanged fixtures pass those variables into their Pi child processes, and the expanded live pane guard discards their completions. The isolated candidate rerun passed 8/13 with the inherited environment and 13/13 with the two variables cleared. The comparison commit passed 13/13 with the inherited environment. Candidate · Comparison · Clean-environment control

## Repairs

| Task | Required change | Validation |
|---|---|---|
| R1 | Correct the two guide references to the shifted stub route block. | The new range at viewer/app/routes.js:1436–1470 matches the established stub code at the comparison commit. |
| R2 | Require an exact launch stamp before applying the new originating-pane fence. Let legacy unstamped Pi completions continue through their existing intake. | All 13 Pi extension tests passed in the inherited verifier environment at the comparison commit and on the repaired tree. The real live Claude, offline Claude and structured Codex startup tests passed. |
| R3 | Keep an incoming later sequence for the exact launch from completing an untracked initial turn while roster readiness is still unobserved. | A deterministic test submits sequence 2 before sequence 1. The real bridge probe also observed sequence 2 then sequence 1 under one source ID. The genuine completion saved startup proof, and matching readiness released the first exact queued input once. |

The runtime fixes are at `4fb3649fddef80cb689e66f6d0105bf8bac02bcd`. The integrated focused checks passed 279 machine and 133 viewer cases, four focused startup cases and all 13 Pi tests. The wrong-pane checks from the prior rounds passed on the stamped live and offline paths. The separately approved verifier report binding work remains in its own follow-up.

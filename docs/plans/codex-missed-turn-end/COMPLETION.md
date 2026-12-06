---
slug: codex-missed-turn-end
date: 2026-12-06
implemented-by: "standard gemini-4-hydrogen workers, gpt-6.2-sol sub-lead"
verified-by:
  - round: 1
    lane: gpt-6.2-sol
    checks: gpt-6.2-sol and gemini-4-hydrogen
  - round: 1
    lane: gemini-4-neon
    checks: gpt-6.2-sol and gemini-4-hydrogen
  - round: 2
    lane: gpt-6.2-sol
    checks: gpt-6.2-sol and gemini-4-hydrogen
  - round: 2
    lane: gemini-4-neon
    checks: gpt-6.2-sol and gemini-4-hydrogen
  - round: 3
    lane: gpt-6.2-sol
    checks: gpt-6.2-sol and gemini-4-hydrogen
  - round: 3
    lane: gemini-4-neon
    checks: gpt-6.2-sol and gemini-4-hydrogen
---

# Completion report for missed Codex turn recovery

## Spec coverage

| Spec item | Origin | Implemented at | Validation |
|-----------|--------|----------------|------------|
| Ordinary acknowledged Codex lead turns with bound rollouts | This run | `viewer/app/sessions.js:278`, `viewer/app/sessions.js:719`, `viewer/app/sessions.js:825`, `connectors/codex/managed-turn.js:256` | Machine cases 1, 4, 8 and 13. Hub integration cases 1 and 2. |
| Dedicated authenticated input with keyed text, byte boundary and generation | This run | `machine/service.js:3186`, `machine/lib/managed-turns.js:86`, `connectors/codex/managed-turn.js:256`, `viewer/app/sessions.js:805` | Machine cases 4, 20 and 22. Hub integration case 2 and the legacy submit-ID regression. |
| Empty browser Enter and superseding input | This run | `viewer/app/routes.js:1309`, `machine/service.js:1867`, `connectors/codex/managed-turn.js:229`, `viewer/app/sessions.js:784` | Machine cases 6, 8 and 19. Hub integration case 1. |
| Bounded positive rollout and pane evidence | This run | `connectors/codex/managed-turn.js:97`, `connectors/codex/managed-turn.js:160`, `connectors/codex/managed-turn.js:276`, `machine/lib/managed-turns.js:278` | Machine cases 1–3, 5, 7, 15–17 and 23–24. Hub integration cases 1 and 2. |
| Metadata-only diagnostics | This run | `machine/lib/managed-turns.js:47` | Machine case 14 and hub integration case 9. |
| Versioned pull with local preparation | This run | `machine/service.js:3186`, `machine/lib/managed-turns.js:240`, `viewer/app/sessions.js:732` | Machine cases 9 and 13. Hub integration cases 2 and 3. |
| Hook arbitration, writer order, stable completion and late-hook suppression | This run | `machine/service.js:685`, `machine/service.js:722`, `machine/service.js:2231`, `machine/lib/managed-turns.js:299` | Machine cases 9–11, 18 and 22 and the same-text provider-turn regression. Hub integration cases 1, 3 and 4. |
| Replay and fresh dispatch verify the same evidence again | This run | `machine/lib/managed-turns.js:124`, `machine/lib/managed-turns.js:240`, `connectors/codex/managed-turn.js:295` | Machine cases 11–12, 15–16 and 21. Hub integration cases 2, 4 and 8. |
| Hub durable end, guard and existing usage holds | This run | `viewer/app/sessions.js:732`, `viewer/app/sessions.js:1048`, `viewer/app/sessions.js:1172`, `viewer/app/sessions.js:707` | Hub integration cases 1, 4 and 7. |
| Exact guarded retry, private payload, earlier genuine end and Take back | This run | `machine/lib/managed-turns.js:115`, `machine/lib/managed-turns.js:325`, `viewer/app/sessions.js:773`, `viewer/app/sessions.js:826`, `viewer/app/sessions.js:853`, `viewer/app/chat.js:186`, `viewer/app/routes.js:974` | Machine cases 9, 12 and 22. Hub integration cases 5, 6 and 8. |
| Machine, hub, connector and Threads documentation | This run | `machine/API.md:24`, `viewer/app/API.md:224`, `connectors/README.md:186`, `docs/guide/threads.md:128`, `docs/guide/README.md:20` | Guide citation audit and diff check. |
| Tracking for genuine turn-end events and the polling seam | Pre-existing | `machine/lib/hook-timing.js`, `connectors/agy/machine.js:272` | Existing machine and hub suites. |

## Deviations from plan

None in recovery scope. During early fixture development, an incomplete launch shim let Codex start in disposable integration worktrees. The fixture processes were stopped and the harness was corrected before verification. The production incident session was untouched.

## Routers

`machine/AGENTS.md` names the new machine recovery helper. `connectors/README.md` describes the coordinated optional machine methods and the hub connector flag.

## Validation evidence

The final machine command and the ordinary-provider switch suite passed.

```text
node --test machine/test/codex-missed-turn-end.test.js machine/test/agy-submit-recovery.test.js machine/test/service.test.js machine/test/char-hook.test.js machine/test/name-guard.test.js
# tests 206
# pass 206
# fail 0
exit 0

node --test viewer/test/app-switch.test.js
# tests 15
# pass 15
# fail 0
exit 0
```

The gates confirmed that a matching string on an unrelated genuine hook cannot claim the current generation, and that normal delivery after expiry of a genuine limit keeps its existing ordering.

The approved viewer command passed all 170 tests. The additional stale-response and missing-enrollment assertions in Case 2 passed a focused run after that update.

```text
node --test viewer/test/app-hub.test.js viewer/test/app-codex-missed-turn-end.test.js
# tests 170
# pass 170
# fail 0
exit 0

node --test --test-name-pattern='case 2:' viewer/test/app-codex-missed-turn-end.test.js
# tests 1
# pass 1
# fail 0
exit 0
```

Case 1 starts and saves two reviewer results through the isolated hub and machine, preserves enrollment through the browser Enter route, and records one paste per completed turn. Cases 3, 5 and 6 assert the order of local hook preparation versus relay, the exact payload and style during an ambiguous retry, and a genuine end saved before its acknowledgment.

The guide audit checked all 1,078 references across 17 guide files after remapping 43 shifted references. The connector export check and `git diff --check` exited 0.

## Known gaps and residual risks

The trigger for the original missing Codex notification remains unknown. Recovery takes effect once an ordinary eligible submission is acknowledged by both services. Turns already stuck at upgrade use the documented clean exit and Restart lead path.

## Remediation rounds

Both lanes verified the primary incident and passed the approved machine and viewer commands at `4171019f0aa88727a5621e5046471c6ab5762abf`. The GPT verifier counted 132,545,008 bytes read in a single 262,144-byte scan. [REMEDIATION-1.md](REMEDIATION-1.md) records the finding.

The corrected scanner reads one window per request. Unfinished pieces stay in a private memory buffer and the persisted complete-row offset lets a restarted process rebuild that buffer. The independent before-and-after probe used the same synthetic rollout in both runs.

```text
Before: request 1 read 172387085 bytes (budget 262144)
After:  request 1 read 262144 bytes, pending
After:  request 2 read 198189 bytes, complete

Approved machine command after the fix
# tests 208
# pass 208
# fail 0
exit 0
```

The dense-row and restart-mid-record regressions failed on the old reader and passed after remediation. The connector export and diff checks passed.

Both independent verifiers passed `938d3ba889795bf768ca1157932febd012a8e3a5` after the read-budget fix. Each ran 208 machine tests, 170 viewer tests and 15 switch tests with zero failures. The GPT verifier independently measured recovery reads through a restart mid-record and found no request above 262,144 bytes.

[REMEDIATION-2.md](REMEDIATION-2.md) records the subsequent full-run failure in the existing step flush test. Its comparison-base run passed. The test now verifies local step and final-event spooling, reset of step state, and a relay only after the hook lock is released.

```text
node --test machine/test/steps-turn-end.test.js machine/test/codex-missed-turn-end.test.js
# tests 26
# pass 26
# fail 0
exit 0
```

## Full verification

Both independent verifiers passed `50a56866679d8bd872cc18efc4f5070dc36598a7`. They reran the 208 machine tests, 170 viewer tests, 15 ordinary-switch tests and the corrected step relay test with zero failures. Connector export and guide citation checks passed. The retry picker selected `machine/test/steps-turn-end.test.js` from the prior full-run commit `938d3ba889795bf768ca1157932febd012a8e3a5`. No rare paths were accepted.

The full runner completed on that same verified commit. The viewer Node suite passed 1,685 tests. The machine suite passed 1,244 tests, with two skips and zero failures.

```text
commit 50a56866679d8bd872cc18efc4f5070dc36598a7
suite viewer-browser exit 0 seconds 921
suite viewer-node exit 0 seconds 272
suite machine exit 0 seconds 213
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 6
suite codex exit 0 seconds 23
suite install exit 0 seconds 64
suite sudo-helper exit 0 seconds 9
```

## Verification after merging main

Independent verification passed on `050ac0b7f79ea3d41be694327c11b8f0ccaddf6d`. The new checks cover the private-entry notice fixture on both submit routes and preserve the behavior of the newer Codex account-switch work. A deterministic spool test puts three activity updates and a turn end in the same millisecond with reverse-sorting delivery IDs and confirms all three updates arrive first.

The full run for this commit passed the viewer Node, machine, test-support, sensitivity, Codex, installer, sudo-helper, and secret-helper suites. Browser verification recorded 2,690 passes, 47 skips, and one Chromium failure in `viewer/test/app-views.spec.js:798`. A detached checkout of the comparison commit `99d5da50478838da174e5f9df38d0f820c2b234f` reproduced the same failure four times in 40 runs. Both versions timed out after five seconds waiting for the project named `retry` and returned the same stale sidebar text. This project-discovery test is unchanged by the recovery work.

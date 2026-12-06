---
slug: restart-live-lead
date: 2026-12-06
implemented-by: "Gemini / gemini-4-hydrogen Standard workers, with Standard/high acceptance retries on T1, T2 and T4"
verified-by:
  - round: 1
    lane: GPT / gpt-6.2-sol
    checks: Gemini / gemini-4-hydrogen
  - round: 2
    lane: GPT / gpt-6.2-sol
    checks: Gemini / gemini-4-hydrogen
  - round: 3
    lane: GPT / gpt-6.2-sol
    checks: Gemini / gemini-4-hydrogen
  - round: 4
    lane: GPT / gpt-6.2-sol
    checks: Gemini / gemini-4-hydrogen
  - round: 5
    lane: GPT / gpt-6.2-sol
    checks: Gemini / gemini-4-hydrogen
  - round: 6
    lane: GPT / gpt-6.2-sol
    checks: Gemini / gemini-4-hydrogen
---

# Completion Report — Restart a live lead from Agents

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| Agents action for an eligible live root lead with a launched session and checkout | this run | `viewer/pages/agents.js:423`, `viewer/app/live-restart.js:115` | Agents projection and browser cases 1–2 |
| Confirmation, cancellation and repeat protection | this run | `viewer/pages/agents.js:455`, `viewer/pages/agents.js:430` | Agents browser confirmation and cancellation |
| Reselection after restart, account waiting and user selection changes | this run | `viewer/pages/agents.js:508`, `viewer/app/live-restart.js:1119` | Agents browser pending result and selection-change cases, hub account wait |
| Persistent error, stale refresh and thread recovery link | this run | `viewer/pages/agents.js:556`, `viewer/pages/agents.js:473`, `viewer/pages/thread.js:1152` | Agents browser failure and stale 409, Threads stopped recovery |
| Bound attempt identifier, polling outcomes and same-attempt retry | this run | `viewer/pages/agents.js:585`, `viewer/app/live-restart.js:1510`, `viewer/app/agents.js:144` | Agents browser lost POST, hub replay tests |
| Authenticated exact target and existing stopped-only behavior | this run | `viewer/app/routes.js:1264`, `viewer/app/live-restart.js:1531` | Hub target and compatibility tests |
| Compatibility, managed exact stop and late events fenced by identity | this run | `viewer/app/live-restart.js:179`, `machine/service.js:1973`, `viewer/app/live-restart.js:125` | Machine stop cases, hub refusal and exact stop recovery |
| Canonical project boundary, permanent eligibility, retirement, Archive and handoff refusal | this run | `viewer/app/hub.js:208`, `viewer/app/routes.js:306`, `viewer/app/live-restart.js:422`, `viewer/app/threads.js:489`, `viewer/app/handoff-ops.js:27` | Hub deterministic contention, remove project, handoff and machine retirement cases |
| Normal placement, same checkout/branch, restart context and saved work | this run | `viewer/app/sessions.js:374`, `viewer/app/live-restart.js:1255`, `viewer/app/threads.js:303` | Hub startup-policy, checkout and preserved queue tests |
| Durable exact stop and launch intent and queue holds | this run | `viewer/app/live-restart.js:911`, `viewer/app/live-restart.js:1244`, `viewer/app/sessions.js:705` | Hub saved-stop and launch interruption, early callback and queue tests |
| Settings-ordered machine invocation with locks released before the launch response | this run | `viewer/app/state.js:181`, `viewer/app/live-restart.js:1346` | Hub dispatch contention and slow preparation |
| Exact current machine identity and settings-ordered adoption and admission | this run | `viewer/app/live-restart.js:341`, `viewer/app/live-restart.js:557`, `viewer/app/live-restart.js:688` | Hub adoption contention, removal refusal and same replacement |
| Normal connector readiness and account rules with private launch data withheld | this run | `viewer/app/sessions.js:434`, `viewer/app/live-restart.js:332`, `viewer/app/routes.js:47` | Hub normal start parity and route privacy |
| Held messages and uploads, attachment draft, card action refusal and uncertain dispatch | this run | `viewer/app/routes.js:1193`, `viewer/pages/thread.js:2769`, `viewer/app/threads.js:321`, `viewer/app/hub.js:508` | Queue, API, Threads draft and hold tests |
| Maintenance, reserved liveness, provider exit and stopped-lead retry | this run | `viewer/app/live-restart.js:1575`, `viewer/app/sessions.js:1379`, `viewer/app/hub.js:384` | Hub slow preparation, current stopped machine after receipt and stopped-only retry |
| Restart context ordering, exact receipt reconciliation, Take back and Send now | this run | `viewer/app/threads.js:369`, `viewer/app/sessions.js:776`, `viewer/app/sessions.js:831`, `viewer/app/sessions.js:857` | Machine forwarded-receipt and viewer restart queue cases |
| Same-thread child message/report/notification routing and historical ownership | this run | `viewer/app/lead-recipient.js:12`, `viewer/app/cards.js:414`, `viewer/app/sessions.js:642` | Restart routing and later child reports/turn end cases |
| Designer continuity and reopening only after delivery of eligible feedback | this run | `protocol/app/lead.md:1186`, `viewer/app/cards.js:12`, `viewer/app/sessions.js:767` | Restart routing and queue delivery tests |
| Existing approval workflow and queued presses retained | this run | `viewer/app/threads.js:360`, `viewer/app/threads.js:767` | Hub existing approval and ordinary card answer tests |
| Page and machine API contracts, role rules, Agents/Threads/handoff guides and index | this run | `viewer/app/API.md:40`, `machine/API.md:21`, `docs/guide/README.md:58` | Protocol rule suite and source anchor checks |

## Deviations from plan

None. Task choices and acceptance findings are in the plan log. The confirmation is inline in the existing Agents details panel.

## Routers

Updated `viewer/AGENTS.md` to route readers to the live restart module and the shared same-thread recipient and designer-feedback helper.

## Validation evidence

The sub-lead reran these isolated task validations before accepting their changes. The task reports preserve the commands and case mappings.

| Task | Report | Acceptance output |
|---|---|---|
| Machine stop and retirement | [T1](reports/T1.md) | `tests 166, pass 166, fail 0` |
| Hub lifecycle, placement, and project/handoff checks | [T2](reports/T2.md) | `tests 294, pass 294, fail 0` |
| Agents and Threads browser behavior | [T3](reports/T3.md) | `398 passed, 28 skipped` in Chromium and Firefox. The skips are existing viewport and mode conditions. |
| Queue, context, and stopped-lead recovery | [T4](reports/T4.md) | `tests 209, pass 209, fail 0`. Handoff import, handoff restart, and protocol rerun `tests 113, pass 113, fail 0`. |
| API and guide documentation | [T5](reports/T5.md) | `tests 59, pass 59, fail 0`. Diff check passed. |
| Card routing and designer feedback | [T6](reports/T6.md) | `tests 19, pass 19, fail 0` |
| Role protocol | [T7](reports/T7.md) | `tests 59, pass 59, fail 0`. Diff check passed. |
| First context acknowledgement and account switch hold | [T8](reports/T8.md) | `tests 24, pass 24, fail 0`. Switch regression suite reported `tests 15, pass 15, fail 0`. |

After merging the page and hub changes, the integrated restart, held-queue and attachment browser subset reported `26 passed (48.4s)`. Source anchors were remapped against the integrated code and the edited references were checked in source.

## Known gaps / residual risks

The three risks listed in [Accepted Risks](PLAN.md#accepted-risks) remain the approved residual risks.

## Remediation rounds

### Remediation 1

The first independent verification checked `9a6616cd6e2954d399c2ae40e4c1bbedcfd8b9ea`. The machine and browser commands passed. Four ordinary stale-event assertions failed in the viewer suite and passed at the comparison commit. The verifier also found incomplete exact retirement and cancellation handling and a missing tab reload recovery. The complete findings and task mapping are in [REMEDIATION-1.md](REMEDIATION-1.md).

- [R1](reports/R1.md) restores ordinary stale-event effects and keeps restart-context replays scoped. Rerun output `tests 186, pass 186, fail 0`.
- [R2–R5](reports/R2.md) confirm retirement before settlement, run exact cleanup during an unanswered start on permanent eligibility loss, preserve the same pending identity through a temporary project-removal marker, and recheck compatibility and ownership before resuming the first stop or outgoing delivery. Rerun output `tests 51, pass 51, fail 0`.
- [R6](reports/R6.md) retains the initiated attempt in its browser tab across reloads, including lost replies and failures, while isolating other-tab attempts. Rerun output `28 passed` in Chromium and Firefox.

The exact validation reruns used each lane’s isolated checkout and all diff checks passed.

### Remediation 2

The second independent verification checked `334a4e119ae88eead8f6b15b01765df1c7e093c8`. The prescribed viewer tests passed 359/359, machine tests passed 166/166, and browser tests passed 406 cases across Chromium and Firefox with 28 conditional skips. Additional isolated API probes identified the four edge cases in [REMEDIATION-2.md](REMEDIATION-2.md).

- [R7](reports/R7.md) keeps the replacement’s authenticated startup failure card open when migrating work from ended leads. Queue and handoff restart rerun `tests 28, pass 28, fail 0`.
- [R8–R10](reports/R8.md) keep retained queues visible to stopped-lead recovery after liveness changes, refuse a previously undispatched stop when a newer lead has superseded the target, and keep an unanswered stop pending through nonconfirming retry refusals. Lifecycle, queue and hub rerun `tests 194, pass 194, fail 0`.


### Remediation 3

The third independent verification checked `4568f0baf063b6f054e5734394930220c7564fe2`. All three prescribed suites and earlier remediation probes passed. The picked multi-repo project test failed on the feature and passed at the comparison commit. See [REMEDIATION-3.md](REMEDIATION-3.md) for the picked failure and the three additional lifecycle findings.

- [R11](reports/R11.md) runs existing multi-repo start and restart assertions with a real MachineService initialized against isolated fixture state. Rerun `tests 44, pass 44, fail 0`.
- [R12](reports/R12.md) scopes lead turn-failure card resolution to the session whose turn ended. A late event from the stopped lead preserves the replacement’s card. Rerun `tests 174, pass 174, fail 0`.
- [R13](reports/R13.md) keeps an inconclusive launch inspection pending, and [R14](reports/R14.md) rechecks only the selected connector’s effective permission. Lifecycle, removal and handoff rerun `tests 56, pass 56, fail 0`. The isolated HTTP probes also recovered the same eligible lead after a lost launch reply and temporary authentication refusal, and preserved a Codex replacement through a change to the Claude setting.

### Remediation 4

Independent verification passed on `98262986aa76c19414f9bf11bdbbc13ef34070df`. The required full run exposed ordinary machine-start compatibility regressions and a Firefox card press fixture race. [REMEDIATION-4.md](REMEDIATION-4.md) records the full output, the precise checks, and the package-polling assertion reproduced on the comparison commit.

- [R15](reports/R15.md) restores untagged retry and cancellation handling while keeping restart-tagged identity and retirement checks. The 82 Kimi and multi-repo tests and 167 machine service and name guard tests passed on rerun.
- [R16](reports/R16.md) waits for previous card presses and their chat refreshes before clicking the next card, and checks the saved question answer in the UI. The four Chromium and Firefox combinations and 12 repeated Firefox desktop runs passed with the original route and payload checks.

### Remediation 5

The fifth independent verification checked `d2b77d46a4a244217c4f48a568a06dac99c0f268`. All prescribed and picked commands and both prior full-run retry checks passed. Its isolated probes identified the two cases recorded in [REMEDIATION-5.md](REMEDIATION-5.md).

- [R17](reports/R17.md) reconciles a tab’s exact outcome from the redacted Agents history when a later attempt has superseded the latest outcome. The 43 viewer tests, 32 Chromium and Firefox live restart cases and isolated two-tab reproduction passed.
- [R18](reports/R18.md) rechecks exact machine identity after the durable retirement write, preserving a different launch and retaining the original fence. The 168 service/name guard tests and 82 ordinary compatibility tests passed. The isolated HTTP race confirmed the old retirement returned an identity refusal and the different replacement launched successfully.


## Final verification

Independent verification 6 passed on `9b743adb392c7ae840fa4d020cc9104ae330d657`. The verifier ran the approved viewer, machine and browser commands, the picked tests and the full-run failure reruns. The full run on that same commit reported:

```text
commit 9b743adb392c7ae840fa4d020cc9104ae330d657
suite viewer-browser exit 1 seconds 1090
suite viewer-node exit 0 seconds 249
suite machine exit 0 seconds 210
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 20
suite install exit 0 seconds 59
suite sudo-helper exit 0 seconds 9
```

The full browser run had one Firefox failure in “keyboard visibility save restores focus only when focus is lost”. On the second Space press, `viewer/test/app-project-board.spec.js:396:77` expected the Backlog checkbox to become disabled and continued to see it enabled. In an isolated checkout at comparison commit `6fc1699d72b8e42e4828710f40ace998b33c0b93`, the same case failed at the same assertion with the same error twice in 64 repetitions. The comparison command was `nice -n 8 npm --prefix viewer run test:browser -- app-project-board.spec.js --project=firefox --grep 'keyboard visibility save restores focus only when focus is lost' --repeat-each=64 --workers=8`. The previous package-polling failure and the previous approval-card press failure both passed in the final full run.

## Verification after merging main

The merge reconciled the restart flow with managed Codex turns, protected account recovery, and private key entry. The first merge verifier passed the approved Node, machine, and browser suites and found that stopping the outgoing lead left its protected recovery card open. The repair reuses existing stopped-lead recovery cleanup for the confirmed identity, with a regression test covering the card and managed turn state. The follow-up verifier passed 73 viewer and two name-guard tests. The full run then passed all suites on the same commit.

```text
commit 06d3a9b58e3b3156c4f332e94e6f2c25dd2e9606
suite viewer-browser exit 0 seconds 1021
suite viewer-node exit 0 seconds 267
suite machine exit 0 seconds 205
suite test-support exit 0 seconds 57
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 23
suite install exit 0 seconds 58
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 38
```

## Account waiting walkthrough and final rerun

The first in-app walkthrough exposed that Agents stayed on the old lead while a new lead had already been reserved and was waiting for an account. The repair publishes that replacement's identity and shows its waiting status. An isolated mobile walkthrough confirmed that the replacement was selected, survived reload, and started under the same attempt when account capacity returned. A subsequent full run exposed an out-of-order assertion in the project-removal contention fixture. The revised test waits for the required machine submit after observing durable adoption. Independent verification passed, and the full rerun passed on the following commit, including 2,729 browser cases with 47 conditional skips.

```text
commit 719ac88c2fdf4314d4a4d6992e2fd30e4f26d4af
suite viewer-browser exit 0 seconds 1024
suite viewer-node exit 0 seconds 270
suite machine exit 0 seconds 207
suite test-support exit 0 seconds 57
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 22
suite install exit 0 seconds 58
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 37
```

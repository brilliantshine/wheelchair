---
slug: terminal-free-starts
date: 2026-12-28
implemented-by: "standard (gpt-6.1-terra) workers, with small sub-lead (opus) commits listed under Sub-lead commits"
verified-by:
  - round: 1
    lane: gemini-4-neon
    checks: gpt-6.1-terra
  - round: 2
    lane: gemini-4-neon
    checks: gpt-6.1-terra
---

# Completion Report — Terminal-free agents when one cannot start

Written for a hostile reviewer: every claim checkable, no claim without evidence. Unprefixed files are in `viewer/app/`; `service.js` is `machine/service.js`; `native/` is `machine/lib/native/`.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| Minimum versions in the manifests, one reader | this run (T1) | `connectors/{codex,claude,kimi,agy,pi}/manifest.js:3`; `connectors/common.js:15` | Validation 1: `machine/test/connectors-contract.test.js`, `machine/test/native-runner.test.js` |
| `availability`, shared by `preflight` and `status()`; `native_starts` | this run (T1) | `native/selection.js:335`, `:342`, `:358` | Validation 2: `machine/test/native-providers.test.js`; `machine/test/service.test.js` status route |
| A start is native-only: one helper shared with `buildStartBody` | this run (T4b) | `start-problems.js:19` | `viewer/test/start-problems.test.js` |
| What counts as a problem; uncertain readings are not one | this run (T4b) | `start-problems.js:9`, `:37` | `viewer/test/start-problems.test.js` |
| Placement leaves out blocked AIs before the lead reserve, families, requested AI and pin | this run (T4b) | `balancer.js:212-241`, `:293` | Validation 4, 5: `viewer/test/start-problems.test.js`, `viewer/test/app-balancer.test.js`, `viewer/test/app-agy-balancer.test.js` |
| Inherited Antigravity pool dropped, asked-for pool kept | this run (T4b, T5) | `balancer.js:218`; `live-restart.js:1301`, `:2061`; `succession.js:1126`, `:1163` | `viewer/test/start-problems.test.js`, `viewer/test/app-agy-succession.test.js` |
| The note | this run (T4b, T6) | `start-problems.js:54`; `balancer.js:370`; `sessions.js:1387`; `planning.js:444`; `viewer/pages/thread.js` `renderWait`; `viewer/pages/agents.js:562` | `viewer/test/app-needs.spec.js` "a skipped AI note appears…"; `machine/test/native-runner.test.js` (start answer) |
| Waiting text | this run (T4b, T6) | `start-problems.js:66`; `wc.js:523`; `agents.js` `helpers()`; `viewer/pages/thread.js` `waitingLine` | `viewer/test/app-needs.spec.js`, `viewer/test/app-thread-helpers.test.js` |
| One card per thread, its lines, dismissal and closing | this run (T4c, T6) | `start-problems.js:80`, `:95`, `:129`, `:147` | Validation 6: `viewer/test/start-problems.test.js`; `viewer/test/app-needs.spec.js`; `viewer/test/app-assistant-popup.spec.js:45` |
| Try again | this run (T4c) | `start-problems.js:136`; `threads.js:1403` | Validation 7: `viewer/test/start-problems.test.js` |
| Update: at most one install request per press | this run (T4c) | `harness-update.js:18`, `:52` | Validation 8: `viewer/test/app-harnesses.test.js`, `viewer/test/start-problems.test.js`; `viewer/test/app-needs.spec.js` "updating a blocked AI…" |
| Definite failures after a launch | this run (T1, T9) | `native/lead.js:565`, `:568`; `native/owners.js:85`; `service.js:8580` | Validation 3, 10: `machine/test/service.test.js`, `machine/test/native-runner.test.js` |
| The reason shows to the starter, in the thread and in agent details | this run (T2, T4b, T6) | `native/tools.js:845`; `viewer/pages/thread.js` `renderDead`; `viewer/pages/agents.js:563` | `viewer/test/app-new-thread.spec.js` "failed first start keeps the message…" |
| Restart after an unconfirmed start; `settle-start` | this run (T1, T4a, T5) | `service.js:5821`, `:8652`; `sessions.js:1441`; `threads.js:881` | Validation 9: `machine/test/service.test.js`, `viewer/test/app-restart-queue.test.js`, `viewer/test/app-native-pilot.test.js` |
| Live restart, handover and gated restart check placement before the stop | this run (T5) | `live-restart.js:2061`; `succession.js:1163`; `succession-policy.js:81` | Validation 11: `viewer/test/app-live-restart.test.js`, `viewer/test/app-agy-succession.test.js`, `viewer/test/app-lead-succession.test.js` |
| A gated restart of a stopped lead waits, with the card and the text | this run (T5, T6) | `succession.js:1001`, `:1398-1430`; `hub.js:863`; `chat-cache.js:91` | `viewer/test/app-needs.spec.js` "a stopped lead waits…"; `viewer/test/app-new-thread.test.js` |
| First message kept and sent once | this run (T4a, T5b, T6) | `sessions.js:1435`; `threads.js:148`, `:158`, `:178`, `:343`, `:557`; `routes.js:412`, `:1727`; `packages.js:689` | Validation 12: `viewer/test/app-new-thread.test.js`, `viewer/test/app-new-stub.test.js`, `viewer/test/app-restart-routing.test.js`, `viewer/test/app-packages.test.js` |
| Marked refusals | this run (T1, T2b, T4a) | `state.js:21`, `:28`; `routes.js:145`; `machine-client.js:94`; `native/owners.js:11`; `service.js:7677`, `:9286` | `viewer/test/app-follow-through.test.js`, `viewer/test/app-machines.test.js`, `machine/test/service.test.js` |
| Agent results, `safeReason`, the same result for every AI | this run (T2, T2b, T5b) | `native/tools.js:368-375`, `:757`, `:808`; `native/tool-client.js:11`; `native/runner.js`; `connectors/codex/native.js` | Validation 13: `machine/test/native-runner.test.js`; `viewer/test/app-planning-remote-single.test.js` (real hub and machine) |
| Kimi reports during a turn | this run (T3) | `connectors/native-acp.js:70`, `:166`, `:198`; `native/protocol.js:64`, `:203`; `native/lead.js:139`; `lead-input.js:920`; `turn-input.js:44` | Validation 14: `machine/test/native-providers.test.js`, `viewer/test/app-durable-lead-delivery.test.js`; C1 |
| Settings row shows the minimum | this run (T4b, T6) | `harnesses.js:25`; `viewer/pages/settings.js:3437` | `viewer/test/app-harnesses.spec.js:754` |
| Terminal projects unchanged | this run | `start-problems.js:37` returns nothing for a start that may use a terminal | Validation 15: `viewer/test/start-problems.test.js` |
| Documents and the guide | this run (T7) | see Routers and the T7 report | T7's `Source:` check: 1,526 cited spans keep their exact text, 25 re-picked, 0 out of range. The sub-lead read the 25 and the new citations against their claims |
| Real checks, C1 and C2 | this run (T8) | report only | `reports/T8.md` and Check Once Built below |

## Deviations from plan

All are recorded in the PLAN.md Log with who decided them.

- A first start that fails after the thread is saved answers 201 with the thread, and a package part whose first start never happened is started through Restart. One Restart lead card appears for it and closes on success.
- `/v1/preflight` gives a fixed reason by exit code (T9). The real check showed that Codex signed out gave no true reason before the launch.
- Two read-only public chat fields were added for the pages: `first_start_waiting` and `restart_start_wait`.
- The Spec's old "one launch" expectation for a stale Kimi sign-in was replaced by the lead's rule, listed in the Log.

## Sub-lead commits

These were written by the sub-lead. Both verifiers read each one in full and found no gap: `4549e290e`, `4930f7044`, `3536442db`, `7321cfee8`, `09f665c07`, `0e53c9bc9`, `48ddb099e` (one `machine/API.md` sentence), and the test commits `ba4c4b73a`, `616a68a22`.

## Routers

- `machine/AGENTS.md`: `lib/native/selection.js` owns native start availability, `service.js` settles unconfirmed lead starts, `lib/native/tools.js` owns agent refusals and reasons, and Kimi report steering is in `connectors/native-acp.js`.
- `viewer/AGENTS.md`: `app/start-problems.js` and `app/harness-update.js` have rows.

Other documents: `connectors/README.md`, `machine/API.md`, `viewer/app/API.md`, `protocol/app/cards-lead.md`, `docs/guide/` and its index.

## Validation evidence

The Spec's commands on the integrated build `015621911`:

```text
1  connectors-contract, native-providers, native-runner                      exit 0  # pass 240  # fail 0
2  start-problems, app-balancer, app-agy-balancer, app-harnesses             exit 0  # pass 162  # fail 0
3  app-native-pilot, app-native-special, app-planning-split, signin-diagnosis exit 0  # pass 69   # fail 0
4  app-new-thread, app-new-stub, app-restart-routing, app-restart-queue      exit 0  # pass 121  # fail 0
5  app-live-restart, lead-succession, succession-policy, durable-delivery    exit 0  # pass 335  # fail 0
```

On the merged T6 code with the composer fix (`0e53c9bc9`):

```text
6  browser: app-needs, app-new-thread, app-harnesses                         100 passed (1.1m)
   browser: app-assistant-popup                                               76 passed (2.7m)
   start-problems, app-new-thread, app-thread-helpers, app-live-restart,
   app-agents, app-harnesses                                                 # pass 313  # fail 0
```

The suites the picker selects for the whole change ran in the full run below.

### Check Once Built

| Row | Owner | Result |
|---|---|---|
| C1 | T8 | Pass, twice (`reports/T8.md`, "C1: handoff-confirmed same-session repeat" and "C1: additional confirmed-handoff repeat"). In one real Kimi 2.11.0 session, report 1 was accepted on the open turn (`injected`). Report 2, sent as that turn ended, was turned away as a stale turn and accepted once by the ordinary route. Each reached Kimi once; the queue ended empty. |
| C2 | T8 | Pass for all five AIs. Signed out and seen: the AI is skipped with a note, or the start waits with a card. Kimi's default account has no certain signed-out reading, so it is left out by ordinary placement without a note. Signed out but status stale: Codex is refused before the launch with the sign-in instruction; Claude, Pi, Kimi and Antigravity make one launch, start no other AI, and give a reason. Pi's and Kimi's reasons do not mention sign-in. |

### Full run and later checks

Full run on the commit verification attempt 2 passed. It used the project's content-addressed test cache. No failures.

```text
commit 75d9f8286ff37ebc9fa66f75b418eda32487b8c9
suite viewer-browser exit 0 seconds 734
suite viewer-node exit 0 seconds 21
suite machine exit 0 seconds 506
suite test-support exit 0 seconds 86
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 27
suite install exit 0 seconds 63
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
```

Focused checks on later commits: None. Later commits change only this plan folder; the lead decides coverage for the commit it pushes.

## Known gaps / residual risks

- The two rows in PLAN.md Accepted Risks.
- On the real Kimi, the machine itself turned away the report sent at the end of a turn, so Kimi's own `noRunningTurn` answer is covered only by T3's fixtures.
- A stale Kimi sign-in gives a general reason ("Kimi Code stopped while starting on …").

## Remediation rounds

### Remediation 1

Attempt 1 (verifier-12, gemini-4-neon) checked `38119ec07` and found one gap: `viewer/test/app-machines.test.js:74` still expected 503 for a failed first start. The sub-lead then ran the viewer Node suite and found two more old expectations in `viewer/test/app-hub.test.js`; both pass at the comparison commit. R1 (worker-65, `8f3300b45`) updated all three. No product code changed.

```text
npm --prefix viewer test -- test/app-machines.test.js test/app-hub.test.js            # pass 88  # fail 0  (merged code)
viewer-node suite at 202002ab8's code, before R1: 187 files passed, 26 cached, 2 failed (app-hub, app-machines)
browser: app-assistant, app-project-lead, app-thread-header-menu                      197 passed (2.9m)
```

Attempt 2 (verifier-13, gemini-4-neon) checked `75d9f8286`: PASS, no gaps.

---
slug: durable-lead-message-delivery
date: 2026-12-06
implemented-by: [Gemini gemini-4-hydrogen, GPT gpt-6.1-terra, GPT gpt-6.2-sol]
verified-by: [GPT gpt-6.2-sol]
---

# Completion Report — Durable lead message delivery

The implementation follows approval `1e485bcf-4b04-4b6d-82a2-465518e1ad9e` at plan commit `b44dc5abf`. The selected verification level is Full.

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Queue inputs, supported connectors, fenced generic writes, and separate consultations | this run | `viewer/app/sessions.js:969`, `machine/lib/lead-input.js:1066` | Provider Send now and bridge fixtures, Pi exclusion, consultation and admission tests |
| Durable reservation with a pinned recipient, input and dispatch intent | this run | `viewer/app/sessions.js:969`, `machine/lib/lead-input.js:389` | Core lost-acknowledgment cases and same-ID draft retry |
| Versioned enrollment and pinned fallback across upgrades | this run | `viewer/app/lead-input.js:344`, `machine/lib/lead-input.js:317` | Legacy submit fence, pending enrollment, browser older-machine Send now, real machine wire case |
| Shared machine input serialization and provider evidence before acceptance | this run | `machine/lib/lead-input.js:389`, `machine/service.js:2761` | Paste/Enter guards, modal and focus checks, and pre-Enter turn change |
| Disposition, stable original provider identity, stopped and discovered panes | this run | `machine/lib/lead-input.js:1384`, `machine/service.js:2252` | Machine receipt integration, stopped Kimi logs, real bridge and successor evidence |
| Read-only receipt lookup and finalization fence | this run | `machine/lib/lead-input.js:965`, `viewer/app/sessions.js:1528` | Machine absent receipt fence and Hub Take back race |
| No repeated paste, exact owned draft and scoped Enter-only retry | this run | `machine/lib/lead-input.js:389`, `machine/lib/lead-terminal.js:1192` | Pending paste and Enter fixtures, retained Codex guarded recovery |
| Displayed terminal action identity, Claude interrupt and refusal-key guidance | this run | `viewer/app/routes.js:1295`, `machine/lib/lead-terminal.js:1063` | Chromium and Firefox captured-frame, selection and scrolling fixtures, machine guards |
| Prompt lifecycle, legacy enrollment transition, compaction and consultation fences | this run | `machine/service.js:2315`, `viewer/app/lead-input.js:471` | Legacy dismissal persistence, pending lookup, guarded replay, compaction and private consultation integration |
| Existing Codex rollout and managed-turn recovery | pre-existing | `connectors/codex/managed-turn.js:300`, `viewer/app/lead-recovery.js:464` | Legacy recovery, protected path and missed genuine turn-end arbitration |
| Recovery through startup, ordinary queue retries, and retained original completion hold | this run | `viewer/app/sessions.js:2527`, `viewer/app/lead-input.js:528` | Real hub and machine restart with active and ended original turns |
| Same-name switch blocking and source-time limit ordering | this run | `viewer/app/lead-input.js:678`, `machine/lib/lead-input.js:1149` | Delayed expired and applicable predecessor limit, deferred switch, existing account-switch guards |
| Replacement ordering, source-bound Send now and original settled context | this run | `viewer/app/sessions.js:757`, `viewer/app/sessions.js:1579` | Real replacement and all three provider Send now fixtures with counted terminal effects |
| Archive and Handoff check before effects, including older machines | this run | `viewer/app/lead-input.js:160`, `viewer/app/threads.js:512`, `viewer/app/handoff-ops.js:26` | Unknown Archive response holds, still-owned transport and Handoff refusal |
| Durable completion preparation, source observation, and predecessor-safe replay | this run | `machine/lib/lead-input.js:1149`, `machine/service.js:2391` | Actual hook bridge through restart and inferred-completion ordering |
| Durable sent history, spill, and exact rendered transcript linkage | this run | `viewer/app/chat.js:150`, `connectors/hub-common.js:128` | Lost acknowledgment through restart, equal inputs, spill, and offline then restored transcripts |
| Published boundaries for future lead succession and mixed versions | this run | `viewer/app/API.md:232`, `machine/API.md:29` | Guides and API source checks |

## Deviations from plan

None. Existing consultation and compaction limits and the exclusions in the approved plan remain the release boundary.

## Routers

- `machine/AGENTS.md` registers the machine receipt and terminal guard modules and their ownership of preparation, replay and browser input admission.
- `viewer/AGENTS.md` records hub receipt reservations, visibility and legacy arbitration ownership.
- `connectors/README.md` records which connector evidence the machine and hub consume. `machine/API.md` and `viewer/app/API.md` document the matching wire and mixed-version requirements.
- User guide sources were updated in the affected sections and where referenced code moved. The source check validated 1,120 references in 17 guide files.

## Check Once Built

1. The real Claude hook bridge wrote the first Stop while the service was unavailable. The resumed run wrote continuation evidence on the same transcript. A fresh MachineService replayed and durably retired the Stop with zero completion or limit effects. A later rate-limited StopFailure settled the same original run, using the captured observation and reset.
2. Two hub registry starts exercised first application of an already expired failure with both newer holds present. The predecessor settled, both newer holds kept their original timestamps and expiries, and the successor's active turn and pending report remained unchanged. Replaying the failure was idempotent. A still-applicable older failure also preserved the newer account hold.
3. Real source-bridge fixtures replayed Claude and Antigravity source records through persisted machine state. Two identical Antigravity inputs used different source coordinates. The first limit affected only the predecessor. The original running successor remained active in persisted state. Separate fixtures verified the same order when idle or interruption fallback ran before ordinary raw-spool drain.

The real isolated Hub and MachineService fixture dropped the original and first-report acknowledgment. It restarted both services and checked the original active, original ended and replaced-lead paths. Every expected input reached tmux through one paste and one Enter, and retained a single sent row. It restored the actual parsed provider transcript after an offline read and verified that the visible input retained its original queue ID. On replacement, refreshed context reached the successor ahead of the saved reports, and the original delivery remained attributed to the original lead.

## Validation evidence

Machine receipt, prompt, bridge and service suites on the integrated machine candidate:

```text
node --test --test-concurrency=2 machine/test/lead-delivery-integration.test.js machine/test/lead-input.test.js machine/test/source-bridge.test.js machine/test/service.test.js
# tests 198
# pass 198
# fail 0
```

Staged completion and provider Send now checks, including exact Claude successor and Antigravity ownership:

```text
node --test --test-concurrency=2 machine/test/source-bridge.test.js machine/test/lead-send-now-evidence.test.js machine/test/agy-submit-recovery.test.js machine/test/lead-delivery-integration.test.js machine/test/name-guard.test.js
# tests 46
# pass 46
# fail 0
```

Subsequent focused machine checks passed eight legacy paths and the exact older/newer observation case. They tested an applied clear, pending and transient replies, confirmation of the original ID on replay, and the older clear's original timestamp.

The final combined viewer command included the real Hub and MachineService restart paths, the two predecessor-limit cases and the legacy concurrency test:

```text
node --test --test-concurrency=2 viewer/test/app-hub.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-live-restart.test.js viewer/test/project-lead.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-restart-queue.test.js
ok 4 - case 3: recovery progresses while hub thread lock is held and finishes without waiting for blocked hook relay
ok 12 - enrolled machine and hub restart after lost initial and report acknowledgments (active)
ok 13 - enrolled machine and hub restart after lost initial and report acknowledgments (ended)
ok 14 - enrolled machine and hub restart after lost initial and report acknowledgments (replacement)
ok 204 - first delivery of an expired predecessor limit settles its turn and preserves newer holds
# pass 347
# fail 2
```

The two combined-run failures were test doubles for capability probes. One counted a read as a submission. The other replied with a generic success to an unknown protocol route. After adjusting those doubles, the exact cases passed:

```text
node --test --test-name-pattern='submit IDs survive a failed delivery|applied trace persists turn end' viewer/test/app-hub.test.js
# tests 2
# pass 2
# fail 0
```

The restart queue, durable delivery and predecessor-limit run passed 35 cases following the same-session upgrade change. The stopped legacy restart fixture verifies that only positive original-session lookup allows context and later delivery.

```text
npm --prefix viewer run test:browser -- test/app-take-back.spec.js test/app-send-now.spec.js test/app-agents-decks.spec.js test/app-terminal-controls.spec.js
6 skipped
127 passed
```

The browser run included ten displayed-terminal scenarios in Chromium and Firefox. The skips were the existing viewport-specific skips in the Agents deck suite. All changed JavaScript files passed `node --check`; `git diff --check` and `node connectors/export.js --check` passed.


## Known gaps / residual risks

The four accepted risks in the plan govern out-of-scope consultation and compaction recovery and the limits of visual permission evidence. The implementation exercises the acceptance paths through real hub and machine processes, real hook bridges, isolated provider logs and a recorded fake tmux. Provider account login and interactive live traffic are outside these fixtures.

## Remediation rounds

### Attempt 1

GPT `gpt-6.2-sol` and Gemini `gemini-4-neon` checked `3191d3df7`. The independent checks passed the terminal-effect counts, stable history through both restarts and replacement, continued Claude Stop and terminal StopFailure replay, and first application of the expired predecessor limit. An additional restart test changed writing style during the lost acknowledgment and preserved the original payload and visible history identity.

Both verifiers found required compaction and switch fixture failures. The verification also found early completion application and two legacy permission replay failures. The five distinct findings and their acceptance checks are recorded in [Remediation 1](REMEDIATION-1.md).

### Fixes after attempt 1

| Finding | Implementation and evidence |
|---|---|
| Completion deferral | An absent submit ID cannot identify a turn. The Hub restart fixture with a pending receipt observes zero early changes, then one original limit after settlement. The independent hub and compaction rerun passed 194 tests. |
| Unidentified legacy open | An open without an identity is superseded while a newer identified hold is active. The identified hold and Needs card survive an older open and clear across Hub restart. The delivery and admission rerun passed 30 tests. |
| Refused tracked clear | An HTTP 422 leaves the original clear in both the registry and spool. The test reloads the machine and acknowledges that exact event after the hub resumes. The machine rerun passed 198 tests. |
| Compaction callback | Usage readings load only on reading and limit paths. The unchanged callback test passed with the other integrated compaction, switch and limit fixtures. |
| Switch continuation | A fake focused composer and bound Codex rollout supply positive evidence to the real restart path. The 14-case switch suite passed. The focused case measures one physical respawn, paste and Enter with one durable continuation row. |

### Attempt 2

GPT `gpt-6.2-sol` and Gemini `gemini-4-neon` checked `f76431976`. Both passed the five first-remediation checks, all Check Once Built cases, and the real lost-acknowledgment restart and replacement counts. Wider verification surfaced seven distinct issues in package Archive, legacy switch reconciliation, worker placement, compaction and switch fixtures, legacy step flush, and the Antigravity guide. [Remediation 2](REMEDIATION-2.md)

### Fixes after attempt 2

| Finding | Implementation and evidence |
|---|---|
| Older-machine package Archive | Persist the admission hold before entering the settings lock, then check fresh package eligibility while holding the lock. The real Hub fixture reads the hold from disk before the one machine POST and checks the successful archive. |
| Existing switch recovery | Reconcile the pinned original legacy receipt before releasing switch dispatch. Unknown keeps the original reservation, running keeps turn ownership, and done records one original sent row before switch and continuation. Pending enrolled receipts retain their own admission hold. |
| Account-wide usage | Apply the source observation to the account it describes even when a separate session reports it. Keep the pane and account checks on session holds. Four predecessor cases pass, including an original observation older than the active account hold with a newer attached reading timestamp. |
| Older-machine compaction and switch fixtures | Return the actual unsupported capability response. The compaction test checks persistence before submit, removes only a newly refused identity and pin, and retains a prior identity and pin. The enrolled Send now fixture binds the newer turn and verifies that a delayed older completion leaves it active. |
| Legacy step flush | Keep the original legacy flush options. Enrolled completion still defers step persistence to the atomic completion save. |
| Antigravity guide | Explain how to move a terminal draft to chat before using queued Send now, with source references to browser guidance and the machine submission guard. |

The integrated remediation gate passed 168 cases across the affected machine and Hub suites. The provider bridge and Send now gate passed 27 cases. The real Hub and MachineService counted restart gate passed all three scenarios again.

### Attempt 3

GPT `gpt-6.2-sol` and Gemini `gemini-4-neon` checked `ea9564ff7`. Both passed the seven previous fixes, the full counted-restart check, and all Check Once Built cases. Additional legacy diagnostics surfaced four distinct gaps. [Remediation 3](REMEDIATION-3.md)

### Fixes after attempt 3

| Finding | Implementation and evidence |
|---|---|
| Preassigned private notice | An explicit unknown lookup in protected queue recovery preserves the notice ID and lets existing recovery proceed. A pinned or uncertain receipt keeps its hold. The existing replay and handoff-exclusion fixture passed. |
| Mixed-version Send now | An unresolved pinned input holds its place against Send now and automatic front inserts. Neither a later click nor a click on the pinned legacy head generates a second POST. A busy older machine defers. A positively identified older machine with ordinary delivery available receives a fresh idle click without a mid-turn flag. |
| Saved legacy payload | The original rendered text and style version are saved before the legacy POST. A Hub restart with changed settings records the exact original render in one sent row with the original ID. A pin without original render evidence waits for positive lookup. |
| Accepted legacy turn Archive guard | The accepted turn has a private completion hold even when the acknowledgment omits submission metadata and the queue entry is already gone. The Hub restarts with the hold. Stale or foreign evidence leaves it in place. Applicable completion releases the guard and preserves existing queue and runtime compaction behavior. |

The integrated notice, switch, live-restart, delivery, admission, compaction and predecessor-limit command passed 122 cases. The focused legacy receipt cases passed eight. The compaction and ordering rerun passed 74 cases. The existing hub submit identity, stale failure and valid or invalid trace cases all passed.

### Attempt 4

GPT `gpt-6.2-sol` and Gemini `gemini-4-neon` checked `cefc0882b`. The required replays and enrolled restart counts passed. The mixed-version reproduction found two pastes and two Enters after an old Claude reply was lost and original lookup later returned 404. The round also found a foreign completion accepted by the legacy Archive guard, a confirmed stopped legacy lead that held replacement delivery, and an intermittent time-of-check issue in the held-relay fixture. [Remediation 4](REMEDIATION-4.md)

### Fixes after attempt 4

| Finding | Implementation and evidence |
|---|---|
| Unknown legacy delivery after upgrade | The Hub persists possible dispatch before the original POST. A 404 lookup, generic failure or missing reply leaves the original reservation. Only a proven pre-input refusal allows a retry. The two-version integration uses a real Hub and both MachineService implementations with recorded tmux. After both restarts and unknown lookup it counted one POST, one paste, one Enter and zero sent rows. Positive original lookup produced one row with the original queue and submit IDs, rendered text and recipient, with no further physical effects. |
| Foreign completion while legacy Archive is held | A receipt-tagged event requires the original legacy submit ID. Wrong or absent identity leaves the original turn and hold intact and sends zero cleanup POSTs. An applicable untagged legacy completion permits one Archive request. |
| Confirmed stopped legacy lead | Successful explicit stop and confirmed machine-listing stop retire the accepted legacy completion hold. Persisted stopped state also reconciles on startup. Unresolved queued sends and enrolled evidence stay attached to the original lead. Both independently reproduced replacement cases passed in the 130-case project-lead and live-restart run. |
| Codex completion preparation during blocked relay | The fixture now waits for its reviewer hook to finish relaying before holding the Hub thread lock. Three additional isolated runs observed the genuine lead completion and flushed step in the machine spool while the ordinary relay remained blocked. |

The combined Hub regression gate passed 230 cases with the legacy replay, Archive, replacement, switch, compaction and predecessor-limit regressions together.

### Attempt 5

GPT `gpt-6.2-sol` and Gemini `gemini-4-neon` checked `16f36d854`. Gemini passed. GPT's additional diagnostics found three gaps in old-machine stop and no-effect evidence. The wider suite preflight found two test doubles that needed to model the approved wire shape. [Remediation 5](REMEDIATION-5.md)

### Fixes after attempt 5

| Finding | Implementation and evidence |
|---|---|
| Apparent stop with the original pane still running | A fresh exact original machine listing must prove `running:false` before retiring held legacy state. A recorded failed `kill-session` left the original live in the Hub and tmux, retained the hold, and returned Archive 409 with zero cleanup calls. |
| Old Antigravity buffer error after Enter | A buffer error retains possible dispatch. The original comparison MachineService produced one POST, paste and Enter and then returned `409 tmux buffer failed` on its internal retry. The Hub's subsequent retry added none. An exact pre-input hold still permits a stable-ID retry. |
| Proven unsent legacy entry on a stopped lead | Retire the expired private attempt only after original stop is confirmed. Preserve its queue ID and priority behind replacement context. Through Hub restart a saved stopped label with machine `running:true` held the entry, then exact `running:false` allowed one replacement write and one sent row. |
| Offline Claude and Kimi Archive fixtures | The Claude fixture asserts the original failure payload and transcript coordinate. The Kimi double answers status separately from its pending and successful Archive responses. The exact comparison and corrected candidate passed all 14 cases. |

The two-version Claude diagnostic again counted one POST, one paste and one Enter across lost acknowledgment, Hub restart and machine upgrade. An unknown lookup produced zero history rows. A positive lookup then produced one original row. A combined preflight spanned 236 tests, with one initial project-lead startup failure while the worktree commit changed. The failed case and both focused replacement cases all passed together on the unchanged candidate.

### Attempt 6

GPT `gpt-6.2-sol` and Gemini `gemini-4-neon` checked `d2d19fd1a`. Gemini passed. GPT confirmed the earlier legacy corrections and found two enrolled stop issues. The unchanged candidate's 236-case integrated regression set, 31-case provider and replay gate, and all three counted enrolled restart cases passed. [Remediation 6](REMEDIATION-6.md)

### Fixes after attempt 6

| Finding | Implementation and evidence |
|---|---|
| Failed enrolled stop finalizes the still-running original | The machine requires exact tmux absence under the existing session lock. A real failed kill left the original running with its accepted receipt and turn ID still active. Pending responses preserve the draft and receipt even if tmux is unreachable or a stored status says stopped. Confirmed stop still applies outstanding genuine replay. |
| Confirmed enrolled stop fails to clear the Hub hold after restart | The accepted ended receipt returns its durable `no_completion_due` marker through scoped lookup. The real two-service restart preserved that marker and cleared the original Hub hold, producing exactly one Archive cleanup call. The checked-in fixture also counts the original terminal effects and sent identity. |

The integrated machine receipt, provider, source bridge, switch, Hub admission and predecessor limit command passed all 265 tests. The actual failed-stop and confirmed-stop diagnostics passed independently.

### Attempt 7

GPT `gpt-6.2-sol` and Gemini `gemini-4-neon` checked `00880d8e`. Gemini passed. GPT independently passed the enrolled explicit stop checks and found separate receipt lookup, spontaneous-loss timing and older Hub permission acknowledgment issues. [Remediation 7](REMEDIATION-7.md)

### Fixes after attempt 7

| Finding | Implementation and evidence |
|---|---|
| Stored stopped label on a still-live pane | Lookup preserved the accepted turn ID and active receipt, and finalize preserved the original buffered draft when tmux showed the exact pane running. An unavailable tmux probe also keeps the receipt and draft. |
| Spontaneous loss before receipt sweep | Lookup retained the active receipt until the existing confirmed-loss sweep prepared terminal evidence. A fresh MachineService and Hub loaded the durable ended receipt, retired the original Hub hold and sent one Archive cleanup call. |
| Old Hub permission clear survives upgrade | The actual old Hub closed the permission card and saved the delivery. After upgrade the exact replay received applied acknowledgment, left zero staged clears, and enrollment succeeded once. A provably newer identified hold stays intact with an older clear classified as superseded. Missing closure evidence, untagged history and conflicting pane generation remain ineligible. |

All 82 integrated machine receipt, source bridge, Hub admission, delivery and limit cases passed. Each of the three separate actual diagnostics passed.

### Attempt 8 and unresolved compatibility decision

GPT `gpt-6.2-sol` checked `338a6ba7`. Gemini was unavailable and the duplicate fallback was stopped. The required counted restart and replay checks and the three preceding repairs passed. Independent verification reproduced a receipt-capable machine permission opened against the old Hub and dismissed after Hub upgrade. The upgraded Hub stages the exact clear and keeps the unanswered Needs card. Enrollment returns 409. [Remediation 8](REMEDIATION-8.md)

Two implementation investigations found the old Hub stores a generic delivery ID separately from its unscoped Needs card. The old Hub can also accept a later prompt with no delivery ID. Those histories can leave the same persisted cards and delivered IDs even though a different prompt is current. The proposed acknowledgment passed the positive two-service fixture but could close a newer permission in the indistinguishable history. The implementation keeps the hold. The plan remains in verification and the full-run command has not started. [Provenance investigation](reports/R8-A-2.md)

### Approved resolution after attempt 8

On question `e6820f09-82bc-4e1c-917a-567ffacd61de`, Collin chose **Use confirmed replacement**. The Spec now includes older-Hub permissions whose Needs card has no verifiable link to its opening prompt in the pre-upgrade migration exclusion. This covers a receipt-capable machine with a delayed clear. The old compatibility investigation remains above.

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Preserve an inherited unlinked permission and current Needs card | this run | `viewer/app/lead-input.js:59-64`, `viewer/app/lead-input.js:1153-1157`, `viewer/app/lead-input.js:1266-1267`, `viewer/app/sessions.js:2010-2035` | Real Hub and MachineService with the original older-Hub persisted format, tracked clear replay after both services restart, delayed open, unscoped clear, ready and completion |
| Require positive original-pane stop evidence and preserve recovered queue order | this run | `viewer/app/sessions.js:2252-2279`, `viewer/app/threads.js:430-437`, `viewer/app/live-restart.js:1039-1055` | Failed kill, stale stopped state, exact successful stop, replacement context, two preserved queue IDs, another restart between the two queued deliveries |
| Retain the existing applied and superseded outcomes | pre-existing | `viewer/app/lead-input.js:1061-1118` | R7-C and the real machine legacy clear replay fixtures |
| Explain user recovery for work-thread, assistant and project leads | this run | `docs/guide/threads.md`, `docs/guide/assistant-and-project-lead.md` | Guide source references trace to the confirmation and replacement paths |

The sub-lead implemented the amendment directly after both worker starts were queued awaiting account capacity. The eligibility rule preserves the existing behavior for a legacy untracked card created by the current Hub by recording that card's ID privately. The older Hub's historical cards remain unlinked. The existing replacement path provides the positive original-pane stop boundary and delivery barriers.

**Focused replacement regression** on `658a88256`:

```text
node --test --test-name-pattern='unscoped older-Hub permission' viewer/test/app-codex-missed-turn-end.test.js
ok 1 - an unscoped older-Hub permission holds queued inputs until confirmed replacement
# pass 1
# fail 0
```

The test counts three replacement input submissions and three matching physical pastes and Enters, for restart context and the two existing queue entries. Sent history records each original queue ID once on the replacement in order, with a machine and Hub restart between delivery of the two entries. The existing counted terminal-effect cases and Check Once Built rows 1–3 also passed in the resumed build's 28-case source-bridge, predecessor-limit and isolated two-service restart run. Earlier verification and implementation results remain recorded above.


Startup reconciliation also covers an older Hub that already marked the original stopped and recorded a replacement while the original pane was still running. The successor cannot send ahead of the inherited queue. Reconciliation preserves both queues until a fresh machine listing confirms the exact original stopped, then moves the earlier entry first using the existing migration. The focused test failed before the amendment at its held-queue assertion and passed with the fix. Applied and superseded replay controls also passed.

```text
node --test --test-name-pattern='startup preserves an inherited permission queue|R7-C:|R1-B:' viewer/test/app-durable-lead-delivery.test.js
# pass 3
# fail 0
```

The combined machine and Hub gate passed all 235 cases after the initial R8-A amendment. It covered machine permission replay, Hub admission and replay, live restart, restart queue, switch, and project-lead Settings Off and recovery.

### Attempts 9 and 10

GPT independently checked `777c88a0e` and `92479d0d6`. Gemini was unavailable and the duplicate GPT placements were stopped each time. Targeted recovery, both sets of receipt effects and Check Once Built rows 1–3 passed. The first run found the disabled-lead stop display and mixed-version API documentation gaps. The second found the later successor restart migration gap and stale Threads source citations. [Remediation 9](REMEDIATION-9.md) · [Remediation 10](REMEDIATION-10.md)

| Finding | Implementation and evidence |
|---|---|
| Disabled lead stop status | `viewer/app/agents.js:170-188` reuses the machine session listing and reports only status for an affected disabled lead. `viewer/pages/agents.js:267-270` shows the confirmation. The Settings Off fixture passed through pending, confirmed and missing-machine-row states with the queue retained. Four Agents tests passed for phone and desktop in Chromium and Firefox. |
| Mixed-version API behavior | The Machine enrollment and Hub durable delivery API sections describe an inherited unlinked card, staged acknowledgment, and the confirmed replacement path while keeping applied and superseded acknowledgments valid. |
| Restarting the recorded successor | `viewer/app/threads.js:389-395` and `viewer/app/live-restart.js:318-328` preserve the original's queue even while its successor is being restarted. The new regression sees zero submits and no movement while the original still runs, then restores the original entry ahead of the successor's entry after confirmation. |
| Threads guide citations | The guide points to `viewer/app/sessions.js:2646-2647` for recovery and delivery. |

### Attempt 11

GPT independently checked `600bd1cb5`. The approval cases, applied and superseded controls, counted terminal effects and Check Once Built rows 1–3 passed. The final Spec commands passed with 305 machine, 306 Hub and 121 browser tests. The six browser skips are the existing layout-specific skips. An earlier machine run hit a bridge timestamp assertion and a repeat hit a fixture port collision. Both tests passed in the final command on the same candidate.

The three remaining gaps and acceptance checks are in [Remediation 11](REMEDIATION-11.md). Project-lead failure recovery now uses the same guarded queue consolidation across its entry points. The Agents status remains available for active recovery or a permission closed by the verified stop, and omits an older answered permission with no queued input. The corrected Agents guide references point to the restart UI. The added failed-successor recovery fixture and the extended Settings Off fixture both passed.

### Attempt 12

GPT checked `62e3d053c`. The three Spec runs passed with 305 machine tests, 307 Hub tests and 121 browser tests with six existing layout skips. The picker commands, counted effects and Check Once Built rows 1–3 passed.

[Remediation 12](REMEDIATION-12.md) records the remaining findings. The original inherited card and queue now outlive confirmed stop and any failed launch. Actual replacement adoption releases the stopped hold and allows the existing migration to move the original entries. The project-lead fixture exercises a still-running original, a confirmed stop with a refused launch, and a successful retry. Its current Off check also confirms a stop with an empty queue and an inherited permission, then verifies a later Off with no fresh stop omits that old status.

### Attempt 13 — Independent verification passed

GPT `gpt-6.2-sol` passed `3ef383a5b31aa5765cfc73f0a97fe7477790f962`. Gemini placement fell back to GPT, and the duplicate was stopped. The picker base was `62e3d053c54966ac2f74834f13e09d5817b403c1`. The comparison and repo-law merge-base was `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

| Validation | Result |
|---|---|
| Spec machine | 305 passed |
| Spec Hub | 307 passed |
| Spec browser | 121 passed, six existing layout skips |
| Picker machine | 38 passed |
| Picker viewer | 1,036 passed |
| Connector export and diff check | Passed |

The verifier confirmed that ambiguous replay preserves the inherited card and newer holds, a confirmed stop with a refused or pending launch keeps the original queue, and a confirmed replacement delivers each eligible entry once in order across restart. Applied and superseded controls, all three counted terminal-effect cases, and Check Once Built rows 1–3 passed. The Settings test confirmed the physical stop status for the current Off cycle, with the queue retained. No new rare paths were accepted.

The full run on that independently verified commit found a chat snapshot regression and 22 browser fixture failures. The seven other suites exited zero. An earlier runner invocation using `--help` was stopped when the runner interpreted it as a log directory. [Remediation 13](REMEDIATION-13.md) records the official full-run summary and comparison results.

`viewer/app/state.js:156-160` now skips reading the contents of an empty or missing sent-history shard. A real shard without a spill marker still appears offline and deduplicates against matching provider transcript coordinates. The combined snapshot and durable-delivery gate passed 49 tests. The targeted retry passed all 25 browser cases across Chromium and Firefox, with enrolled Send now and actual restart-context completion in the fixtures. The original counted terminal effects and Check Once Built evidence remain above.

### Attempt 14 — Independent verification passed after the full-run repairs

GPT `gpt-6.2-sol` passed `95d455eeb434e322fe007ad691c4199508d5c02a`. Gemini placement fell back to GPT, so the duplicate verifier was stopped. The picker base was the failed full-run candidate `3ef383a5b31aa5765cfc73f0a97fe7477790f962`. The comparison and repo-law merge-base was `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

| Check | Result |
|---|---|
| Remediation Node retry | 49 passed |
| Remediation browser retry | 25 passed |
| Spec machine | 305 passed |
| Spec Hub | 307 passed |
| Spec browser | 121 passed, six existing layout skips |
| Displayed terminal controls | 10 passed |
| Source replay, legacy clear, and predecessor limits | 24 passed |
| Picker name guard | 2 passed |

The verifier independently repeated the original permission, restart and counted terminal effects, and Check Once Built rows 1–3. Missing and empty sent-history shards involved zero content reads. The existing saved shard without a spill marker preserved history and merged with its exact provider record. The browser retries exercised enrolled Send now and the older-machine deferral, busy queueing, restart completion before Archive, file-only uploads, and the visible terminal typing notice. The picker selected both whole Viewer suites for the full run. Zero new rare paths were accepted.

The full run on `95d455eeb` passed eight suites. The only failure was the Firefox Project tools rename fixture. It passed eight isolated repetitions. The fixture now waits for the initial Windows reachability status before the existing rename and save actions. All 12 focused repetitions passed. [Remediation 14](REMEDIATION-14.md)

### Attempt 15 — Independent verification passed

GPT `gpt-6.2-sol` passed `837aed2e62fc5bd065c8d50980a84e62b90c868d`. Gemini placement fell back to GPT, and the duplicate was stopped. The picker base was `95d455eeb434e322fe007ad691c4199508d5c02a`. The comparison and repo-law merge-base was `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

| Check | Result |
|---|---|
| Firefox rename retry | 12 passed |
| Picker Project tools browser spec | 240 passed, four screenshot capture skips |
| Spec machine | 305 passed |
| Spec Hub | 307 passed |
| Spec browser | 121 passed, six existing layout skips |
| Previous full-run repair retries | 49 Node and 25 browser tests passed |
| Check Once Built | 24 passed |
| Additional receipt and displayed terminal checks | 61 Node and 10 browser tests passed |

An independent fixture using the actual older Hub confirmed that equivalent stored evidence can belong to either the current Needs card or its predecessor. The candidate staged the ambiguous clear in both histories and preserved the current card across reload. The verifier again passed the applied and superseded controls and counted three submits, pastes, and Enters for the restart context and two queued inputs, with one sent row per input in order across another restart. The original active, ended, and replaced-lead receipt scenarios and all Check Once Built cases passed. Zero new rare paths were accepted.

## Full suite on the verified candidate

The full runner exited zero. It used Node suite concurrency 3 and the repository defaults for all other suites.

```text
commit 837aed2e62fc5bd065c8d50980a84e62b90c868d
suite viewer-browser exit 0 seconds 1040
suite viewer-node exit 0 seconds 401
suite machine exit 0 seconds 339
suite test-support exit 0 seconds 57
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 22
suite install exit 0 seconds 47
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 35
```

Viewer Node passed 1,836 tests, the machine suite passed 1,356, test-support passed 55, and the browser suite passed 2,744 with 47 skips. The recovered older-Hub decision, counted effects and all Check Once Built cases remain covered by the evidence above.

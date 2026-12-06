# Verification attempt 1 remediation

Checked commit `13f3f85e61832643fd94f18f41eee3954fa69b84`.

## Findings as reported

> GAP: Spec 1 — `machine/lib/hook-post.js` drops `origin` (`{ account, generation }`) whenever `hookTiming` is populated (which is true for every Codex `agent-turn-complete` hook via `connectors/codex/manifest.js:152-160`), so neither direct hook POSTs nor spooled raw events carry `origin`. As a result, delayed source-pane hooks during an in-flight switch (`machine/service.js:2521-2528`) are silently ignored and post-switch delayed hooks from `previous_pane` (`machine/service.js:2530-2532`) bypass `forwardSourcePaneTurn` and are misattributed to the new account and generation (`machine/service.js:2572-2573`) — `machine/lib/hook-post.js:43-49` (`payloadItem = { ...item, hook_timing: hookTiming }` overwrites `payloadItem = origin ? { ...item, origin } : item`; reproduced with `WHEELCHAIR_ACCOUNT=acct-a WHEELCHAIR_PANE_GENERATION=1 node machine/lib/hook-post.js ...`, which spooled `{"type":"turn-ended","thread-id":"t1","turn-id":"u1","hook_timing":{...},"session":"wc-test-lead"}` with no `origin`)

— wc-8bab39972da9-verifier-2

> GAP: Spec 1 — When an ordinary switch fails during `requestSwitch` (machine rejects `POST /switch` or is unreachable across retries), any `target.switching.downgrade_evidence` attached while the switch was in flight is discarded without establishing a recovery hold, leaving the downgraded source pane unheld (unlike `switch-failed` at `viewer/app/sessions.js:995-1008`) — `viewer/app/sessions.js:823-841` (`else { delete target.switching; await restoreSwitchLimit(hub, target, from); }`)

— wc-8bab39972da9-verifier-2

> GAP: Spec 2 — Rare path: `captureProtectedBoundary()` checks `Number.isInteger(createdAt)` before waiting past the boundary millisecond for unbound first-turn submits, but `connectors/codex/machine.js:383-387` stores `created_at` as an ISO string (`new Date().toISOString()`), so the guard is always `false` and the wait never runs (`correlateSubmission` requires strict `rowMs > createdMs` at `connectors/codex/machine.js:315`) — `machine/service.js:2001-2004`, `connectors/codex/machine.js:383-387`

— wc-8bab39972da9-verifier-2

> GAP: Spec 1, hook origin — Adding timing data drops the emitting account and pane generation from the outgoing payload. A real Codex completion sent through the bridge produced a raw spool record with `hook_timing` and no `origin`. During an ordinary switch, the machine drops completions that lack this stamp. [hook-post.js:37](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/machine/lib/hook-post.js:37) [service.js:2521](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/machine/service.js:2521)

— wc-8bab39972da9-verifier

> GAP: Spec 1, replacement pane generation — The ordinary switch fixture generated a Codex launch command with generation `1` for a replacement pane recorded as generation `2`. The machine builds the launch environment before advancing the generation, so preserving the hook stamp alone would still leave replacement-pane evidence stale. [service.js:1318](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/machine/service.js:1318) [service.js:1332](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/machine/service.js:1332) [service.js:1551](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/machine/service.js:1551)

— wc-8bab39972da9-verifier

> GAP: Specs 1 and 4, original effort — With a blank configured pin and recovered source effort `high`, a destination turn on the assigned model at `low` confirmed the assignment, cleared the hold, and overwrote the saved effort. Confirmation checks only the configured effort. [lead-recovery.js:161](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/viewer/app/lead-recovery.js:161)

— wc-8bab39972da9-verifier

> GAP: Specs 3 and 4, alternate account eligibility — A recently downgraded alternate remained eligible with an active recovery cap and only pre-downgrade ordinary quota evidence. Recovery placement preferred the ordinary snapshot, which omitted the recovery cap, and required fresh positive evidence only for the current source or a legacy-capped alternate. [usage.js:97](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/viewer/app/usage.js:97) [usage.js:311](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/viewer/app/usage.js:311)

— wc-8bab39972da9-verifier

> GAP: Spec 2, unsent input after restart — Rare path: a simulated stop after the submission intent was saved and before Enter left zero Enter presses. After reloading state, the machine kept returning `pending` and successive hub retries kept the queue unresolved. [service.js:1994](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/machine/service.js:1994) [service.js:2103](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/machine/service.js:2103) [lead-recovery.js:384](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier/viewer/app/lead-recovery.js:384)

— wc-8bab39972da9-verifier

## Fixes

| Task | Objective | Owned files | Lane | Validation |
|---|---|---|---|---|
| R1 | Preserve hook origin when adding timing metadata | machine/lib/hook-post.js, machine/test/service.test.js | Gemini | Machine service, switch HTTP and name guard |
| R2 | Stamp the replacement pane generation in resume argv | machine/service.js, machine/test/switch-http.test.js | Gemini, same machine worker as R1 | Machine service, switch HTTP and name guard |
| R3 | Use the actual ISO creation time for first-turn managed input | machine/service.js, machine/test/service.test.js | Gemini, same machine worker as R1 | Machine service, switch HTTP and name guard |
| R4 | Carry a downgrade hold through synchronous ordinary switch rejection | viewer/app/sessions.js, viewer/test/app-switch.test.js | Gemini | App switch, assistant and project-lead |
| R5 | Compare trusted destination effort to the saved original effort | viewer/app/sessions.js, viewer/app/lead-recovery.js, viewer/test/app-switch.test.js | Gemini, same hub worker as R4 | App switch, assistant and project-lead |
| R6 | Require fresh ordinary evidence for an alternate with its own downgrade cap | viewer/app/usage.js, viewer/test/app-usage.test.js | GPT sub-lead | App usage and app switch |

The findings about hook origin are the same defect. The timestamp finding is fixed because first-turn input protection is an explicit requirement and targeted fixture. A crash precisely between recording an intent and pressing Enter leaves the unaccepted message queued and may leave recovery paused. This rare path is recorded in Accepted Risks.

## Dispatch and acceptance

- R1–R3 were assigned to `wc-8bab39972da9-worker-5`, Gemini gemini-4-hydrogen.
- R4–R5 were assigned to `wc-8bab39972da9-worker-4`, Gemini gemini-4-hydrogen.
- R6 was reproduced with a targeted regression. The old code admitted the alternate with pre-cap evidence. The hub and usage suites then passed 71 checks with the fix. Account eligibility now requires evidence after the newer of the current source hold and any prior recovery cap.
- R1–R3 accepted (band: scout). The machine worker retained numeric fixture compatibility while parsing ISO boundary times, and used a dedicated subprocess fixture to prove timing and origin survive both direct and spooled delivery. The machine acceptance suite passed 174 tests and the integrated restart check passed.
- R4–R5 accepted (band: scout). The hub worker used the same source restoration helper for request rejection and event failure. Destination evidence can update the saved effort after confirmation. The recovery hold's original effort takes precedence over newly observed destination defaults. The hub acceptance suite passed 164 tests.
- Integration reproduced a shared-file durability failure by delaying an older `sessions.json` rename after a second session write recorded the protected switch as done. Machine persistence now writes session updates in order. The fixture's final state changed from running to done and retained the destination account.

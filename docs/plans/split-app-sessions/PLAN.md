---
slug: split-app-sessions
status: verifying
created: 2026-12-29
---

# Split up the app file that starts agents and delivers their messages

**Idea:** `IDEA.md` — what this is for and why. Goal and Constraints live there.

## Open Questions

None.

## Watch List

Empty. W1 is settled in D7, W2 in D8.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is thorough | Collin's choice | user |
| D2 | Bugs found while moving code are noted, not fixed here | Confirmed with IDEA.md | user |
| D3 | No "recorded size limits" to update | The check compares with main; there is no list. Correction from the package lead | adopted |
| D4 | The new files require each other directly, set their exports before their requires, and `sessions.js` stays as a front door (Q1) | Alternatives: one-way layers with backward calls passed in, which changes signatures around both loops and is harder to prove; one shared object holding the functions, which rewrites nearly every internal call and would let replaced functions reach internal calls, a behaviour change. Trade-off: files become smaller and findable, not independent, and the delivery files still call each other in loops. Collin is told this at approval, and that an owner is a documented label nothing enforces, with many fields also written outside these files. One-way layers stay possible later; choosing them now reopens S1, S4 and the proof | defaulted |
| D5 | `event` becomes 15 ordered steps sharing one `ctx`; every other long function moves whole (Q2) | `IDEA.md` promises named steps for `event` only. The others force no file over 500 lines, and leaving them whole keeps the proof simple. `startSessionAttempt`, `deliver`, `deliverEnrolled` and `applyLegacyResult` stay over 200 own lines, so changes there can still collide; Collin is told this at approval | defaulted |
| D6 | One pull request, made by a repeatable split script and checked by a separately written comparison (Q3) | Several would each conflict in the same file and leave main half split. Same method as the machine service split | defaulted |
| D7 | PR #437 is ignored (W1) | Collin will not merge it, recorded in the machine split's log on 2026-12-28 | defaulted |
| D8 | MAP.md's Not checked items: declaration ownership, calls and loops, and `event`'s phases were traced while drafting. Shared-field writers come from a scan and T4 confirms them; they affect only the documented owner table. Ordered walks of the other long functions and the older maps are not relied on, since those functions move whole and are compared. Export objects passed around are covered by the front door being one unchanged object | The lead checked `hub.thread` reading from disk, the lock around `hub.event`, `event`'s closures and the module-level values against source | defaulted |

## Spec

Bare line numbers are `viewer/app/sessions.js` at 420b4c516. "Trial" means a throwaway split made while planning, in which every file loaded first in its own process, size and lint checks passed, and 87 viewer Node files passed (2,699 tests), including all 82 the picker selects for `sessions.js`.

**Design.** The functions move, unchanged, into plain files under `viewer/app/sessions/` that require each other. `viewer/app/sessions.js` stays as a front door with the same 75 exports. `event` becomes a loop over 15 named steps that hold its original statements in order.

The same thing as a picture: the rest of the app keeps using one front door, and a message or event goes through small files behind it.

```mermaid
flowchart TD
  A[Rest of the app and the tests] --> B[sessions.js, the front door]
  B --> C[Start files: start an agent]
  B --> D[queue: a message waits]
  B --> E[event: an agent reports something]
  D --> F{delivery-gates: may it be sent now?}
  F -- no --> D
  F -- yes --> G[deliver files: send it]
  G -- outcome recorded --> E
  E --> H{next of the 15 steps}
  H -- step says stop --> I[answer the machine]
  H -- last step --> J[save the thread]
  J --> F
  K[queue-retries and reconcile: timer and app restart] --> F
```

**Owners**
- Public entrance and export list: `viewer/app/sessions.js`. Callers: everything outside the folder.
- Order of event steps: `STEPS` in `sessions/event.js`.
- Where a function lives: S1, then `viewer/AGENTS.md`.
- Proof that code only moved: `docs/plans/split-app-sessions/compare.js`.

**Non-goals.** No behaviour change or bug fix; no new state objects; no split of other large files or old tests; no machine service or page change; no picker logic change; no consumer moved off `sessions.js`.

### S1. Files

Trial line counts, imports included. Comments travel with the item below them.

| File | Lines | Job | Holds |
|---|---:|---|---|
| `session-lookup.js` | 10 | Find an agent in a thread by name | session |
| `turns.js` | 117 | Begin and end a turn, and record its steps and thinking | KINDS counts running trimSteps thinkingSince countThinking beginTurn closeSteps closePrivateSpan noteVisibility privateStep endTurn activityEvent |
| `applied-trace.js` | 36 | Log when an event was applied | UUID_RE defaultTraceLogger traceLoggerFor isConsistentTiming emitAppliedTrace |
| `quota-pools.js` | 13 | Tell which quota pool a start uses | validPool splitStart splitProvider |
| `follow-up-prompts.js` | 61 | Text of automatic follow-ups, and which waiting messages are pinned | REFUSAL_RECOVERY_SOURCE EMPTY_TURN_RECOVERY_SOURCE REFUSAL_CONTEXT_TOOLS emptyTurnFollowUpText refusalFollowUpText isRealQueuedInput isPinnedQueueEntry dropUnpinnedRefusalFollowUps isUnresolvedPinnedEntry |
| `public-view.js` | 87 | What the browser may see of an agent and its waiting messages | isPublicEntry refusedBeforeTypingWrite publicQueueEntry publicQueues publicSession |
| `tool-status.js` | 73 | Record project tool problems and their card | PROJECT_TOOLS_TITLE projectToolProblems applyProjectTools refreshProjectTools |
| `placement.js` | 236 | Choose the provider, account, model and effort | SESSION_ROLES resolveModel resolveScout checkEffort helperEligible HELPER_PROVIDER_ERROR checkWorkerTier choosePlacement replacementPlacement preparePlacement |
| `start-request.js` | 157 | Build a start and send it to the machine | newSessionName START_TIMEOUT_MS assertLaunchQuota recordStartFailure invalidateNativeProgram startOnMachine UNANSWERED baseField sessionProject buildStartBody checkedBuildStart provisionBuild |
| `start-checks.js` | 144 | Rules for who may start what, and how a waiting start is recorded | ALLOWED_START adoptLeadReceipt hasChosenBase hasUnansweredBuild isBuildChild assertBuildStarter standaloneBuild WAIT_FIELDS setWaitDetail clearWait projectLeadStart pendingNativeRole applyProjectLeadCapabilities comparisonPlan assertWorkerTask bindComparisonChild restoreLeadSelection |
| `start-split.js` | 91 | Starts that draw on a split quota | SPLIT_TUPLE dispatchAttempt frozenTuple splitPlacement retireSplitStart splitTargetGate admittedSplitReceipt holdSplitStart heldSplitStart |
| `start-resume.js` | 223 | Resume a start the machine never answered | resumeSplitStart resumeUnanswered adoptUnanswered |
| `start.js` | 466 | Start an agent | startSession startSessionAttempt finishStart |
| `waiting-starts.js` | 95 | Retry starts that are waiting | awaitingWaitingReceipt retryWaiting |
| `readiness.js` | 65 | Decide that an agent is ready or idle | markIdleIfFresh recoverRosterReady hasUntrackedStartupTurn matchesStartupCompletion |
| `queue.js` | 285 | Add, take back and restore waiting messages | restoreUnresolvedEntriesToOriginals refreshRestartContextEntry enqueue isTakeBackableUserEntry takeBack migrateSettledEndedLeadQueues |
| `reports.js` | 124 | Pass a helper's report to whoever started it | deliverReport settleMatchedReport |
| `delivery-gates.js` | 144 | Decide whether a message may be sent now | COMPACT_HOLD_TIMEOUT_MS isCodexSession isManagedTurnEligibleSession needsRestartEndEvidence isCompacting held isLegacyAmbiguousHead deliveryBlockReason canDeliver isValidGeneration filterDeliveryHead hasSuccessionWork |
| `usage-holds.js` | 101 | Hold messages at a usage limit and release them | hasNativeUsageHold restoreNativeUsageDeadline LIMIT_ROOM_MS limitRoomAsked limitRoomDue checkNativeUsageHold settleExpiredLimit releaseLimits |
| `deliver.js` | 312 | Send the next waiting message | deliver |
| `deliver-legacy.js` | 334 | Sends without a saved receipt | isDefiniteLegacyPreEffectError performLegacySubmit applyLegacyResult applyFirstDeliveryEffects recordDelivery |
| `deliver-enrolled.js` | 455 | Sends with a saved receipt | publishSubmission enrolledAccountLimit deliverEnrolled applyEnrolledResult deliverInitialization |
| `delivery-wakes.js` | 185 | Run sends outside the thread lock and wake waiting messages | splitStates MAX_ORDINARY_WAKES splitState splitFence runSplitJob selectTurnInput collectTurnInput wakeOrdinary isFollowUpdateDispatching releaseTransferred |
| `send-now.js` | 125 | Send now, and moving a message to the front | requestSendNow sendNow prioritize |
| `manual-retry.js` | 55 | Retry a message or agent check when the user asks | retryHeadIdentity retryOrdinaryHead retryRosterReadiness |
| `queue-retries.js` | 210 | Retry waiting messages on a timer | canRecover recoverManagedTurn needsQueueRetry queueRetrySlots MAX_QUEUE_RETRY_SLOTS retryQueues |
| `message-watch.js` | 148 | Check that a sent message really started a turn | activeWatchCalls watchedRoute messageStartCapability watchPolicy releaseWatchBusy tickMessageStart startWatchedDelivery |
| `switching.js` | 80 | Move an agent to another account | CARRY_ON restoreSwitchLimit rollbackOrdinarySwitch requestSwitch tryDeferredAutoSwitch |
| `verifier-recovery.js` | 405 | Open, settle and recover verification rounds | verificationOpen applyOmissionReceipt confirmSlot2Stopped deliverComparisonOmission verificationOmit recoveryForStart prepareRecovery exactRecoveryReceipt dispatchRecovery applyStagedRecovery settleRecovery replayRecoveryStarts verificationSettle comparisonAttemptsToClose closeComparisonAttempts retryVerifierRegistrations retryComparisonOmissions |
| `agent-requests.js` | 208 | Requests agents make about other agents | sessionRequest replacedWorker |
| `stop.js` | 212 | Stop an agent and tell its starter | legacyStopNeedsProof exactStopped confirmOriginalStopped stopManagedSession stopHelperWithRoster finishManagedStop notifyEnded cancelPostVerifySessions needsPostVerifyCancel stopSession |
| `work-reads.js` | 45 | Read a thread for background work | readThreadForWork readSnapshotForWork retirementFenced |
| `roster-poll.js` | 192 | Notice agents that ended | liveNames rosterWork MAX_ROSTER_SLOTS pollDead |
| `reconcile.js` | 149 | Restore threads after an app restart | reconcileLeadThread reconcileStartup |
| `event.js` | 40 | Run the steps for one agent event | event; new `STEPS` |
| `event-continue.js` | 6 | The signal to go on to the next step | new `CONTINUE` symbol |
| `event-intake.js` | 348 | Load, check and classify an event | steps 1-5 |
| `event-limits.js` | 214 | Readings and usage limits | steps 6-8 |
| `event-turns.js` | 307 | Failed, ready and ended turns | steps 9-11; launchDiffers |
| `event-finish.js` | 301 | Prompts, bookkeeping, save and deliver | steps 12-15; requestCompact |

The job text is also the one-line comment in the file and its router row. `send-now`, `manual-retry` and `session-lookup` were not in the trial, so sizes for them and the files they came from are estimates. "Retrying a message" has two rows: `manual-retry` and `queue-retries`.

The folder avoids name clashes in `viewer/app/` and gives the picker one pattern. `require('./sessions')` still finds the file before the folder.

### S2. Calls and load order (Q1)

| Design | Callers and tests | Moved code edited | Cost |
|---|---|---|---|
| **(a) Files require each other, front door** | Nothing changes, including load-time destructuring and replaced exports | Relative `require` paths only | Any file can still call any other |
| (b) One-way layers, backward calls passed in | Nothing changes outside | Signatures and calls around two loops | Harder to prove and follow |
| (c) One shared object | Replaced functions could now reach internal calls: a behaviour change | Nearly every internal call | Imports stop showing who uses what |

(a) is the simplest that holds. Moving to (b) later stays possible; choosing it now reopens S1, S4 and the proof.

**Rules**
1. A file exporting only function declarations sets `module.exports` on its first code line, before any require. Declarations are hoisted, so a half-loaded file already exposes them all.
2. A file exporting any `const`, including one that holds a function (all of `quota-pools.js`), exports at the bottom and must not be in a loop. The split script refuses otherwise.
3. No file in the folder requires `../sessions.js`.
4. Imports between the new files are all at the top, so a running app never picks one up from a newer checkout. Existing lazy requires stay lazy.

**Loops.** The old file has two: 13 functions around `deliver`/`event`, and 4 around `startSession`. As files, 15 were in loops in the trial. The calls that close them:
- `start-resume` ↔ `start`: resumeSplitStart calls startSession; startSessionAttempt calls resumeUnanswered.
- `queue` ↔ `deliver`: enqueue calls deliver; deliver calls refreshRestartContextEntry.
- `usage-holds` ↔ `deliver`: settleExpiredLimit and releaseLimits call deliver and enqueue; deliver calls settleExpiredLimit.
- `deliver` ↔ `deliver-legacy`, `delivery-wakes`, `message-watch`: applyLegacyResult, wakeOrdinary and startWatchedDelivery call deliver. `send-now` and `manual-retry` call into this loop; nothing in it calls them.
- `deliver-enrolled` ↔ `delivery-wakes`: applyEnrolledResult calls wakeOrdinary, deliverEnrolled calls splitState; runSplitJob calls applyEnrolledResult, collectTurnInput calls deliverEnrolled.
- `deliver-enrolled` → `event`: applyEnrolledResult. Back: event steps call deliver, enqueue, wakeOrdinary, watchPolicy and deliverReport; step 3 also calls event.

All happen inside functions, never while loading.

**Consumers.** All keep requiring `sessions.js`. Tests that replace its properties work as now, because the old file never called through its own exports.

### S3. State

Each module-level value exists once, unexported, in the file that uses it: `defaultTraceLogger`, `limitRoomAsked`, `splitStates`, `activeWatchCalls`, `rosterWork`, `queueRetrySlots` (files in S1). That is five WeakMaps and one logger.

Shared fields. This lists every session, thread or message field that two or more of the new files assign, from a scan of direct assignments. Copies made in `public-view.js` are left out. A row covers the field and anything nested in it (for example `send-now` clears a retry time inside `_lead_input`). The owner is the file whose router row documents what the field means; nothing enforces it, and files outside the split write many of them too.

| Fields | Owner | Other new files that write it | Main writers outside the split |
|---|---|---|---|
| `queue`, `thread.queues` | `queue` | deliver, deliver-legacy, delivery-gates, delivery-wakes, event-turns, follow-up-prompts, message-watch, roster-poll, send-now, start | lead-input, lead-recovery, succession, threads, live-restart, quiet, planning, follow-through, helper-recovery, project-follow-delivery, archive-confirmed |
| in-flight sends (`splitState`) | `delivery-wakes` | deliver, deliver-enrolled, send-now | none |
| `live`, `status`, `ended_at`, `end_reason` | `stop` | event-finish, event-turns, readiness, roster-poll, start, start-resume, start-split, turns, verifier-recovery | live-restart, planning, succession, threads, project-lead |
| `pending_start`, `unanswered_start`, `start_failure`, `start_unconfirmed`, `dispatch_attempt_id`, `local_run_id`, `build_press`, `comparison_build`, `expected_version`, `_comparison_plan`, `_placement`, `_previous_lead` | `start` | placement, roster-poll, start-checks, start-request, start-resume, stop, verifier-recovery | live-restart, planning, threads, succession |
| `turn_started_at`, `turn_ended`, `turn_ended_at`, `active_submit_id` | `turns` | deliver-enrolled, deliver-legacy, event-finish, event-intake, event-limits, event-turns, message-watch, readiness, reports, roster-poll, start, start-resume, verifier-recovery | lead-input, lead-recovery, project-follow-delivery, succession |
| `context_tokens` | `event-turns` | event-finish | none found |
| `owes_reply`, `awaiting_answer`, `finished`, `_finished_at`, `_working_after_finish` | `reports` | deliver-enrolled, deliver-legacy, start, start-resume, turns | planning, live-restart, comparison-recovery |
| `min_turn_end_seq`, `managed_turn_*`, `applied_turn_end_seqs`, `awaiting_turn_end_seq`, `awaiting_restart_context_start_seq`, `restart_context_min_turn_end_seq`, `legacy_completion_hold`, `thread.delivered_ids` | `event-finish` | deliver, deliver-enrolled, deliver-legacy, event-intake, event-limits, event-turns, roster-poll, stop, switching | lead-recovery, live-restart |
| `_native_empty_turn_streak`, `_carry_on_at` | `event-turns` | queue, start-resume | none found |
| `limited_until`, `native_limit`, `limit_resume`, `limit_observed_at` | `usage-holds` | deliver-enrolled, event-limits, event-turns, switching | lead-recovery, routes, succession |
| `compacting`, `compacting_since` | `delivery-gates` | deliver-enrolled, deliver-legacy, event-finish, stop | live-restart, planning, project-follow-delivery |
| `switching`, `last_switch` | `switching` | event-limits, event-turns | lead-recovery |
| `ready`, `launch_confirmed`, `roster_*`, `pane_generation`, `session_instance` | `readiness` | event-intake, event-limits, event-turns, message-watch, roster-poll, start, turns, verifier-recovery | live-restart, succession, threads, lead-recovery, lead-input |
| `hook_transport` | `event-intake` | deliver-legacy, event-limits | none found |
| `project_tools` | `tool-status` | start, start-resume | none found |
| `_helper_stop_pending` | `stop` | roster-poll | none found |
| `quiet_check_at` | `viewer/app/quiet.js` | deliver-enrolled, deliver-legacy, event-limits, event-turns, switching | - |
| `submit_id`, `_lead_input`, `_managed_retry`, `delivery_error`, `style_version` | `viewer/app/lead-input.js` | deliver, deliver-enrolled, deliver-legacy, send-now | message-start, project-follow-* |
| a card's `answered` | `viewer/app/cards.js` | event-finish, event-turns, tool-status | - |

T4 repeats the scan on the built files, including `Object.assign` and object-literal writes, adds any field with two or more writing files that is missing here, treats a write to a nested value as a write to its parent field, and corrects the outside writers by reading them.

### S4. `event()` in 15 steps (Q2)

`event` keeps its exact signature and defaults, then:

```js
const ctx = { hub, payload, receivedAt, /* every other parameter */ };
for (const step of STEPS) {
  const result = await step(ctx);
  if (result !== CONTINUE) return result;
}
```

A step takes what it needs from `ctx`, holds its original statements unchanged, writes back what later steps need, and ends with `return CONTINUE`. Original `return` statements stay as written and end the event.

| # | Step | Base lines | Main values passed on |
|---:|---|---|---|
| 1 | openEvent: load, authority, duplicates | 3821-3851 | thread, requiresRecoveryAuthority |
| 2 | checkLaunch: stale launch, staged recovery | 3852-3901 | target |
| 3 | routeSideEvents: archived, idle, succession, activity | 3902-3956 | shouldDeliver*, endedRestartIdentity |
| 4 | classifyTurn: kind of end, deferred completion | 3957-4034 | recovered*, deliveryTargets, type, structured, turnEnded, lateIdleEnd, 7 more |
| 5 | matchTurn: generation, stale or older turn | 4035-4111 | payload*, pendingSwitch, effectiveStaleTurnEnd, legacyCompletion, loadReadings, 5 more |
| 6 | recordReadings: report lookup, usage, model evidence | 4112-4167 | reportWork, downgradeHandled, staleOrMismatchedLimit, 5 more |
| 7 | attributeLimit | 4168-4204 | limit, limitEnded |
| 8 | applyLimit: hold, choose switch, resume | 4205-4273 | pendingSwitch*, resumeExpiredLimit |
| 9 | applyFailure | 4274-4330 | - |
| 10 | applyReady: failed switch, ready | 4331-4395 | recoverableRefusal |
| 11 | applyTurnEnd: report, refused or empty turn | 4396-4529 | - |
| 12 | applyPrompt: compaction end, prompts, delivery id | 4530-4571 | promptResult |
| 13 | settleTurnEnd: sequence numbers, holds, follow-through | 4572-4637 | appliedTurnEnd, eventSubmitId, followEndReason |
| 14 | finishTurn: compact decision, guards | 4638-4693 | compact |
| 15 | saveAndDeliver: save, then schedule and deliver | 4694-4749 | always the final answer |

`*` marks an existing value the step changes. Sets and records are shared by reference, as before.

- **Closures.** `payload` is reassigned at 4044. Every earlier closure that reads it runs at once, or belongs to the idle branch that returns (3918).
- **Added waits.** The loop adds a few microtask turns per event and no I/O. Harmless because:
  - `hub.thread` reads a fresh copy from disk (`state.js:510`), so each event works on its own record;
  - every traced production caller holds the thread lock: `hub.js:414`, `retry-delivery.js:56` and `:86`, `retryQueues`, startup replay, `launch-admission.js:119`;
  - no check on shared memory (`hub.closed`, the frozen-handoff check) is separated from its action by a step boundary;
  - `setImmediate` work still runs after them.
- **`applyTurnEnd`** is one `if (turnEnded)` block. Splitting it means repeating the condition and carrying an inner value, so it stays whole.

**Other long functions move whole:** startSessionAttempt, deliver, deliverEnrolled, applyEnrolledResult, applyLegacyResult, sessionRequest, pollDead, finishStart. None pushes a file past 500 lines, and the moved-function rule allows those over 200.

### S5. Complete list of intended differences

1. Relative `require` paths, for the new folder.
2. Imports repeated per file; `chooseSwitch` and the Antigravity names required directly instead of through a local.
3. Exports per file; `sessions.js` becomes the front door.
4. `event`'s body becomes `ctx` and the loop. New: `STEPS`, `CONTINUE`, 15 step functions with their `ctx` lines.
5. The microtask turns in S4.
6. A one-line job comment per file. The old header comment (line 4) stays in `sessions.js`.
7. Other `viewer/app` files first load in a different order.

### S6. Delivery and proof (Q3)

**One pull request.** Several would each conflict in the same file and leave main half split. Reviewers read S5 and rely on the comparison. If it cannot pass with only the S5 differences, the lead tells the package lead before going on.

Two scripts in `docs/plans/split-app-sessions/`, marked as used once: `split.js` with `manifest.js`, and `compare.js`, written without sight of `split.js`. `compare.js` checks:
1. every declaration exists once, with the same syntax tree and comments;
2. the steps' statements, joined in the order of the real `STEPS`, equal the old `event` body, with the same parameters and defaults;
3. **values passed between steps**, worked out separately from the old function: everything a step reads was set earlier, and every change read later is written back. A function made in one step and used in another is made once per event and passed as the same function (`loadReadings`, which remembers its own promise across steps 6 to 8). It must not read a value that code outside that function reassigns after it was made;
4. **imports:** every outside name resolves to the same module and export as before;
5. rules 1-3 of S2, and one copy of each S3 value;
6. the front door has the same 75 names, in order, and each one is the original declaration of that name, not just the same kind of value;
7. any difference not in S5 fails.

Checks 3 and 4 matter: the trial comparison lacked them and missed a dropped `ctx` value and a wrong import made on purpose. It did catch swapped steps and a changed constant.

**Taking in main.** Generated files are never edited by hand. When main changes `sessions.js`: take main's version whole, run `split.js` (it stops on an unassigned name or a missing or out-of-order step anchor), update the manifest, run `compare.js` against the new base, then redo the guide remap and picker commands.

**PR #437** (open, conflicts with main) changes some of these functions. Collin will not merge it (`docs/plans/split-machine-service/PLAN.md:362`), so the build ignores it.

### S7. Compatibility

- **Test picker.** Without an entry, a change to `start.js` loses 88 of today's 91 picks, because its name matches `start-problems.test.js`; five other files tried fell back to both whole viewer suites. Add one **non-additive** entry, `viewer/app/sessions/**`, listing the 90 test files picked for `sessions.js` today (82 viewer Node, 4 browser, 4 machine) and the new `sessions-modules.test.js`. In the trial, all files then selected exactly today's set. Keep the existing entries. A later test of this code must be added by hand; the picker test in S9 fails until it is, whether the test loads `sessions.js` or a file in the folder.
- **Guide:** 29 references in five pages. None spans two new files. Remap by script, then open each.
- **Routers and comments:** `viewer/AGENTS.md:28` and `:49`, one row per new file using its S1 job, the S3 table; `connectors/contract.js:22` (`checkEffort` is now in `placement.js`); the `sessions.js` path in `machine/test/name-guard.test.js:28` becomes `placement.js` (that test passes either way).
- **Lint suppressions:** none for `sessions.js`. No test was found that reads its text or line numbers.
- **Install and update:** No list of app files by name was found. The updater moves the whole checkout and the installer restarts the viewer (`install.sh:483`).

**Edge cases.** An event that stops early runs no later step, and a step that throws reaches the caller with nothing further saved, both as now. No saved field or format changes, so old and new code read the same files.

### S8. Tasks

| # | Objective | Owns | After |
|---|---|---|---|
| T1 | Split script and manifest; run it | `split.js`, `manifest.js`, `viewer/app/sessions.js`, `viewer/app/sessions/**` | - |
| T2 | Independent comparison | `compare.js` | -, parallel with T1 |
| T3 | Load test, picker entry, name-guard path | `viewer/test/sessions-modules.test.js`, `test-support/test-map.json`, `test-support/test/pick-tests.test.js`, `machine/test/name-guard.test.js` | T1 |
| T4 | Guide remap, routers, comment, field scan | `docs/guide/`, `viewer/AGENTS.md`, `connectors/contract.js` | T1, parallel with T3 |

### S9. Validation

| Item | Check |
|---|---|
| S1-S6 | `compare.js --base <commit>` passes, and fails for each of these made on purpose: a changed token; a newline after `return`; two steps swapped; a dropped `ctx` value; a changed import; a removed export; two export bindings swapped; a second WeakMap |
| S1 | `node test-support/code-checks.js --require-all`; if a checker is missing, run without the flag and say so |
| S2-S4 | New `viewer/test/sessions-modules.test.js`: each file loads first in its own process with no undefined import; every `ctx` name a step reads is a parameter or written by an earlier step |
| Message order | `app-message-start-recovery.test.js:268`, `app-lead-messages.test.js:231`, `app-durable-delivery-admission.test.js:634` (saved before delivery) |
| Retries | `app-message-start-recovery`, `app-report-retry`, `app-queue-watchdog`, `app-durable-lead-delivery` |
| Restart recovery | `app-restart-queue`, `app-restart-routing`, `app-live-restart`, `app-message-start-recovery.test.js:436` |
| Switching, limits, compaction | `app-switch`, `app-lead-receipt-limits`, `app-codex-stop`, `app-compaction` |
| Starts, stops | `start-problems`, `app-ended`, `app-planning-split`, `app-kimi-hub` |
| S7 picker | `node --test test-support/test/pick-tests.test.js machine/test/name-guard.test.js`. New case: a change only to `sessions/start.js`, and one only to `sessions/event.js`, each pick exactly, suite by suite, what a change to `sessions.js` picks at that moment plus `sessions-modules.test.js`. Comparing with the live selection, not a fixed list, makes a test missing from the entry fail. The same case searches `viewer/test` and `machine/test` for files that require anything under `viewer/app/sessions/` and fails if one is not in the entry |
| S3, S7 routers and guide | Every new file has one router row and every router path exists; the S3 scan rerun on the built files finds no unlisted shared field; each of the 29 guide references opens on the code it describes |
| Staged verifier events | `app-comparison-launch-integration.test.js:672` (evidence that arrives before the replacement start is confirmed) |
| Whole change | `node test-support/pick-tests.js --base <commit>` on the committed split, then every command it prints |

**No direct test today:** load order from any entry and values passed between steps (the new file covers both); the full order of `event`'s phases (`compare.js` covers it once; no permanent test is added).

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Two threads report usage for the same account at the same instant, and the added microtask turns change which reading is written first | Rare path: a sub-millisecond race across two threads. The write order between threads was never fixed, since the usage file is shared and the lock is per thread | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | Isolated hub with a fake machine that marks the agent busy on each accepted message. Three messages wait for a busy agent. Stop the hub and start it on the same state, then send the turn end for the original turn and for each of the first two messages. Each turn end releases exactly the next message; all three arrive once, in order | planning, round 1 |
| C2 | The hub stops after a send is saved but before its answer arrives, then restarts. The receipt is reconciled and the message is not sent twice | planning |
| C3 | A turn end posted to the real hub route, with a report and a queued message. The event is saved, the starter gets one report, then the next message goes out | planning |
| C5 | A starting lead with no first prompt has a waiting message, and the fake machine reports it ready for that exact launch. The real retry route saves that it is ready and sends the message once | round 2 |
| C4 | In a disposable clone, the real updater moves from the old commit to the split commit. The viewer restarts and serves threads from the new files | planning |

## Review Rounds

### Round 1 — 2026-12-29

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `c5606753c`. **Outcome:** unclean

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | S3 misses fields several new files write | upheld | S3 rebuilt from a full scan; T4 repeats it |
| intent | minor | Approval note omits that ownership is only documented | upheld | D4 |
| intent | minor | Retry and Send now hidden in `delivery-wakes.js` | upheld | S1: `manual-retry.js`, `send-now.js` |
| intent | minor | Most files have no job text; T4 output unchecked | upheld | S1 Job column; S9 row |
| intent | minor | `session` and `stopSession` are misplaced | upheld | S1: `session-lookup.js`; `stopSession` in `stop.js` |
| intent | minor | Picker list can go stale silently | upheld | S9 compares with the live selection |
| mechanics | blocking | S6 closure rule forbids `loadReadings` | upheld | S6 check 3 reworded |
| mechanics | minor | Export-first fails for `const` functions | upheld | S2 rules 1 and 2 |
| mechanics | minor | Swapped export bindings would pass | upheld | S6 check 6; S9 mutation |
| mechanics | minor | Rare path: usage readings from two threads race | accepted-risk | Accepted Risks |
| mechanics | minor | New test not in the picker entry; case too weak | upheld | S7, S9 |
| mechanics | minor | No picker run on the finished split; 87 against 82 | upheld | S9; Spec intro |
| mechanics | minor | Staged verifier events not checked | upheld | S9 row |
| mechanics | minor | C1 sends too few turn ends | upheld | C1 rewritten |

### Round 2 — 2026-12-29

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `90c11ae1f`. **Outcome:** clean

**Changed since Round 1** (`git diff c5606753c 90c11ae1f -- docs/plans/split-app-sessions/PLAN.md`):
- S1: a job for every file; new `session-lookup.js`, `send-now.js` and `manual-retry.js`; `stopSession` moved to `stop.js`
- S2: rules 1 and 2 (what may export first); which files call into the delivery loop
- S3: owner table rebuilt from a full scan; what T4 rechecks
- S6: comparison checks 3 (functions shared between steps) and 6 (export bindings)
- S7 and S9: picker entry and its test, router and guide checks, staged verifier events, whole-change picker run
- D4 approval note, C1, one Accepted Risk, #437 text

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | S3 lost which other new files write a field | upheld | Column restored from the scan |
| intent | minor | `context_tokens` and `hook_transport` have unfitting owners | upheld | S3 |
| intent | minor | Picker guard misses tests that load a folder file directly | upheld | S7, S9 |
| mechanics | minor | Same picker gap, with `send-now` as the example | upheld | S7, S9 |
| mechanics | minor | Nested writes such as `_lead_input` unclear | upheld | S3, T4 |
| mechanics | minor | Real retry route on a starting lead unproven | check-once-built | C5 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky: Split the session file into focused files with a repeatable script | `docs/plans/split-app-sessions/split.js`, `manifest.js`; `viewer/app/sessions.js`; `viewer/app/sessions/**` | standard (gpt-6.1-terra) | wc-3eabe44fed12-worker | split rerun, load check, code-checks, S9 behaviour rows | done |
| T2 | tricky: Write the independent proof that code only moved | `docs/plans/split-app-sessions/compare.js` | standard (gpt-6.1-terra, effort high) | wc-3eabe44fed12-worker-9 | S9 row 1 breakages on its own real-size sample; on the real split by the sub-lead | done |
| T3 | Load test, picker entry and name-guard path | `viewer/test/sessions-modules.test.js`, `test-support/test-map.json`, `test-support/test/pick-tests.test.js`, `machine/test/name-guard.test.js` | standard (gpt-6.1-terra) | wc-3eabe44fed12-worker-7 | S9 rows S2-S4 and S7 picker | done |
| T4 | Point the guide, routers and comments at the new files; repeat the field scan | `docs/guide/`, `viewer/AGENTS.md`, `connectors/contract.js` | standard (gpt-6.1-terra) | wc-3eabe44fed12-worker-8 | S9 row S3, S7; code-checks | done |
| T5 | Write scripts for Check Once Built rows C1, C2, C3 and C5 | `docs/plans/split-app-sessions/checks/c1-*`, `c2-*`, `c3-*`, `c5-*` | standard (gpt-6.1-terra, effort high) | wc-3eabe44fed12-worker-5 | each passes on the old code and fails when broken; the sub-lead runs them on the split | done |
| T6 | Write the script for Check Once Built row C4, a real update onto the split | `docs/plans/split-app-sessions/checks/c4-*` | standard (gpt-6.1-terra) | wc-3eabe44fed12-worker-6 | passes between two commits; the sub-lead runs it on the split | done |

## Log

- 2026-12-29: checked other threads. No thread with a live lead changes message delivery; "Mockups side by side" is gallery work. PR #437 is the only open pull request that does (W1).
- 2026-12-29: second look at other threads before review: no thread with a live lead changes message delivery.
- 2026-12-29: round 2 clean; plan ready for approval.
- 2026-12-29: Ready check passed: the app and machine service answer, claude and codex are installed, Codex preflight passed.
- 2026-12-29: Build started. T1, T2 and T5 run first; T3 and T4 follow T1. T5 writes the C1 to C5 scripts against the old code, and the sub-lead runs them on the finished split. The shape of the step functions (how `ctx` is read and written) is fixed in both the T1 and T2 briefs so that neither author needs the other's file.
- 2026-12-29: The first T2 worker returned no files and no blocker. The brief was rewritten as six committed steps and restarted fresh with effort raised one level, medium to high.
- 2026-12-29: The first T5 worker finished only the C1 script and named no blocker. C4 became its own task, T6. T5 restarts fresh from the C1 commit with effort raised one level, medium to high.
- 2026-12-29 — Choice: T1, `split.js`: uses `viewer/node_modules` unless `WHEELCHAIR_LINT_MODULES` names the pinned lint packages.
- 2026-12-29 — Choice: T1, `split.js`: prints each step's reads and writes on every run.
- 2026-12-29 — Choice: T1, `split.js`: refuses `this`, `__dirname`, `__filename`, non-literal requires and unexpected `module` or `exports` uses.
- 2026-12-29 — Choice: T1, generated files: the Antigravity names come from `connectors/agy/selection.js`, which is the same object as `connectors.antigravitySelection` (checked). The worker did not list this one.
- 2026-12-29 — T1 accepted (band: self): `send-now.js`, `manual-retry.js`, `session-lookup.js` and `stop.js` keep the load rules, so S1 stands. The sub-lead read `split.js`, the front door, the step wiring and several files, regenerated the split with no change, ran code-checks, and checked with a separate small script that the joined step bodies equal the old `event` body. All 18 S9 test files passed in the worker's run. `compare.js` still has to prove the moved bodies.
- 2026-12-29: the whole viewer Node suite passed on the merged split (5,236 tests, 0 failed).
- 2026-12-29 — Choice: T6, `c4-update.js`: starts the real detached updater directly in the clone, without a machine service.
- 2026-12-29 — Choice: T6, `c4-update.js`: saves a stub thread through the real route with the fake machine, so no agent starts.
- 2026-12-29 — Choice: T6, `c4-update.js`: a load hook records each new file by hash and process, and every one must have been loaded.
- 2026-12-29 — Choice: T6, `c4-update.js`: `C4_TEST_NO_RESTART=1` exists only to prove the check fails without a restart.
- 2026-12-29 — Choice: T6, `c4-update.js`: skips dependency and browser downloads and links the existing viewer packages.
- 2026-12-29 — Choice: T6, `c4-update.js`: uses the Linux systemd path with stand-in commands; only the viewer is started.
- 2026-12-29 — T6 accepted (band: scout; the script sits under `docs/plans/`, which the size count leaves out, so the sub-lead read it whole): C4 passes from 420b4c516 to c3b2a8f64, and the restarted viewer loaded all 40 new files.
- 2026-12-29: the T2 worker asked the lead about inner names that shadow a name that becomes an import (`session` in `stop.js`, `event` in `verifier-recovery.js`). Lead's answer: moved code keeps its syntax trees and nothing is renamed. `compare.js` accepts a shadowed import only where the same binding in the same declaration already shadowed that name in the base, worked out from the base and not hard-coded. Any other shadowed import fails. `split.js` has no shadowing rule, so it needs no change.
- 2026-12-29 — Choice: T3, `sessions-modules.test.js`: parses with `espree`, already a development dependency of the viewer, and loads four files at a time.
- 2026-12-29 — Choice: T3, `sessions-modules.test.js`: also requires each value in the `ctx` literal to be an `event` parameter.
- 2026-12-29 — Choice: T3, `pick-tests.test.js`: finds tests that load a folder file by resolving literal relative requires, before comparing the selections.
- 2026-12-29 — Choice: T3, `test-map.json`: keeps the picker's own order. The new test is also picked for `sessions.js` by its name, so that pick is now 83 viewer Node files, not 82.
- 2026-12-29 — T3 accepted (band: scout; the sub-lead read the 117 lines itself while tracing the failure below): the 33 picker and name-guard tests and the 3 load tests pass on the merged branch.
- 2026-12-29: T3 found that the split broke the name guard. `split.js` imported the Antigravity names from `connectors/agy/selection.js`, which app code may not name. This replaces the T1 choice above: they now come from `connectors` as `const { antigravitySelection: { ... } } = require(...)`. The sub-lead fixed `split.js`, regenerated five files, and made the load test check names taken from inside an export.
- 2026-12-29 — Choice: T4, `remap-guide.js`: matches ignoring indentation and `require` prefixes, needs one unique match, and always starts from the base pages, so a rerun gives the same result.
- 2026-12-29 — Choice: T4, `viewer/AGENTS.md`: session and thread `project_tools` have separate entries, and session delivery errors and style are apart from the message fields.
- 2026-12-29 — Choice: T4, field scan: lists candidates broadly, and each one was then read by hand.
- 2026-12-29 — T4 accepted (band: scout): all 29 guide references remap with no change on a rerun, and all 40 files have one router row. The scout found missing and wrong writers in the shared-field table; the sub-lead checked each in source and corrected eight rows. A stale comment in `viewer/test/project-lead.test.js` now names `deliver-legacy.js`. Weak guide citations that were weak before the split are left as they were.
- 2026-12-29 — Choice: T5, C2: a proxy holds the machine's answer until the restart, and the check reads the saved submit ID and a receipt lookup, not the chat view.
- 2026-12-29 — Choice: T5, C3: starts a reviewer through the real session route, and reads the saved file at the moment each message is sent.
- 2026-12-29 — Choice: T5, C5: runs the hub in the test process with the real routes, and holds the thread lock during the normal poll so that the retry route is what records readiness. It waits out the real 20-second startup grace.
- 2026-12-29 — T5 accepted (band: scout; the scripts sit under `docs/plans/`, which the size count leaves out, so the sub-lead read them whole).
- 2026-12-29: C1, C2, C3 and C5 pass on the merged split at f4dd2312a. C4 passed at c3b2a8f64 and is run again before verification.
- 2026-12-29: the T2 worker was sent the lead's answer about shadowed imports, and told that the Antigravity names arrive as `const { antigravitySelection: { ... } } = require(...)`, because the name guard requires it. It has still not seen `split.js` or `manifest.js`.
- 2026-12-29: the second T2 worker finished `compare.js`. On the real split it fails for one reason only: it does not follow the nested `antigravitySelection` import, whose form it was told late. Its unused-import check also never fires. A fresh worker restores the file and fixes both at the same effort. The sub-lead does not edit it, having read `split.js`.
- 2026-12-29 — Choice: T2, `compare.js`: uses `viewer/node_modules` unless `WHEELCHAIR_LINT_MODULES` names the pinned lint packages.
- 2026-12-29 — Choice: T2, `compare.js`: ties each comment to its position among the tokens of its declaration or step.
- 2026-12-29 — Choice: T2, `compare.js`: identifies an accepted shadow by declaration, name and position in the base, and prints it in the passing line.
- 2026-12-29 — Choice: T2, `compare.js`: treats callbacks of ordinary array methods as run at once, and checks every other callback for values changed later.
- 2026-12-29 — Choice: T2, `compare.js`: loads each front door in its own process and compares the exported functions' text.
- 2026-12-29 — Choice: T2, `compare.js`: follows nested import patterns by one general rule for the base and the split.
- 2026-12-29 — T2 accepted (band: self): `compare.js` passes on the real split against 420b4c516. The sub-lead read it whole, then made 14 breakages on clones of the real tree; each failed for the right reason and an untouched clone passed. No T2 worker saw `split.js` or `manifest.js`.
- 2026-12-29: All tasks merged. The S9 checks and C1 to C5 pass on the integrated build at e067e210c. Verification attempt 1 starts.
- 2026-12-29: Verification attempt 1 passed at 877d6d3bc with no gaps and no rare paths. The first full run there had two failures in `machine/test/service-live-restart.test.js`, which does not load the split code. The second full run on the same commit passed every suite. COMPLETION.md has both.

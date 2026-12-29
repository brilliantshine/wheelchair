---
slug: split-machine-service
status: ready-for-review
created: 2026-12-28
---

# Split up the program that runs agents on each machine

**Idea:** `IDEA.md` — what this is for and why. Goal and Constraints live there.

## Open Questions

None.

## Watch List

Empty. W1 is settled in S8, W2 and W3 in S7, W4 in D7.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is thorough | Collin's choice | user |
| D2 | Bugs found while moving code are noted, not fixed here | Keeps any breakage traceable to the move; confirmed with IDEA.md | user |
| D3 | Methods move into files installed on the service's prototype; stateless functions become plain modules; state stays on one object (Q1) | Alternatives: objects owning their own state, or turning methods into functions. Both rewrite call sites, break the 37 prototype-only test objects or instance stubs, and contradict "tests pass with only path or import changes". Trade-off: nothing enforces who may write a shared field, so owners are documented. Moving a file's state into its own object stays possible later. Choosing otherwise would reopen the file list, the proof and Q2 | defaulted |
| D4 | One pull request, made by a repeatable split script and checked by a separately written comparison (Q2) | Several would each conflict in the same file and leave main half split. Reviewers read the short list of intended differences | defaulted |
| D5 | `runSubmit` moves whole, so `submit.js` is about 580 lines | It is the riskiest path, and breaking it up gives up the proof that it is unchanged. IDEA.md asks for most files under 500, not all | defaulted |
| D6 | Only `handle` is broken up | No other function forces a file over 1,000 lines | defaulted |
| D7 | MAP.md's Not checked items: 1, 3, 5 and 6 were traced while drafting (assignment by meaning, module names and load cycles, outside users by search, route order). 2 is partly traced and only affects the owner labels in S1. 4, 7, 8 and 9 are not relied on because bodies move unchanged and the picker entry in S7 is explicit | The lead checked the gate, the Git route, the final 404 path, both `emitEvent` checks, the picker's matching rules and the one source-text test against source | defaulted |

## Spec

Sizes and results marked "prototype" come from a throwaway split made while planning. Bare line
numbers are `machine/service.js` at 6f25a0575.

**Design.** Methods move, unchanged, into files under `machine/lib/service/` and are installed on
`MachineService.prototype`, so `this`, method names, instance stubs and
`Object.create(MachineService.prototype)` keep working. The stateless top-level functions become
ordinary modules. State stays on the one service object.

**Owners**
- Installing methods: `machine/lib/service/install.js`; caller: `machine/service.js`.
- Order in which requests are matched, and the agent gate: `machine/lib/service/routes.js`; caller: `listen`.
- Initial state: the constructor in `machine/service.js`. Changes to shared fields: the table in S1.
- Where a method lives: S1, then `machine/AGENTS.md` once built.
- Proof that code only moved: `docs/plans/split-machine-service/compare.js`; callers: workers and verifiers.

**Non-goals.** No behaviour change or bug fix; no new state objects; no split of other large files or old tests; no change to `viewer/app/sessions.js` or pages; no test-picker logic change.

### S1. Files

All under `machine/lib/service/`. Line counts are from the prototype, imports included. Leading comments travel with the item below them.

**Plain modules (all 44 functions, plus constants)**

| File | Lines | Holds |
|---|---:|---|
| `constants.js` | 18 | ROOT, DEFAULT_STATE, HUB_HEADER, TOKEN_HEADER, UPLOAD_LIMIT, IMAGE_TYPES, COMPARISON_* , PREVIEW_TIMEOUT_MS, INSTALL_* |
| `values.js` | 39 | die json listWords stripAnsi shellQuote threadName safeName validSlug storedName uploadName accountDir |
| `files.js` | 18 | mkdir atomicWrite readJson |
| `http.js` | 52 | bodyOf send requestJson; new `NOT_HANDLED` |
| `commands.js` | 40 | command commandAsync gitIdentityArgs |
| `adapters.js` | 15 | defaultAccount machineKeyedTools isSafeEffort; `adapters` |
| `repositories.js` | 64 | normalizeGithubOrigin sentBase prBaseArgs linkInstalledPackages |
| `plan-files.js` | 166 | planFiles; gitAsync, PLAN_FILES, ARCHIVED_ARTIFACT |
| `submissions.js` | 56 | isProtectedSubmit consumedStructuredSubmission legacyAttempt legacySubmission legacyTransferResult submitBinding sameSubmitBinding textDigest submitEvidence recordSessionSubmit |
| `session-view.js` | 33 | publicSession paneSnapshot |
| `start-options.js` | 51 | composeRolePrompt startOptions; mode, effort and role constants |
| `install.js` | 17 | new `installMethods` |

`maybeTailscaleIp` goes in `startup.js` and `parseArgs` stays in `service.js`. The transcript limits stay beside their only user, `transcripts.js`.

**Method files (272 methods; `handle` is in S3; `constructor` and `listen` stay)**

| File | Lines | Job and methods |
|---|---:|---|
| `state.js` | 175 | Locks, saved state, credentials: withThreadLock withSessionLock withHookLock getManagedTurnKey persistSessions persistArchiveMarkers persistSuccession persistRetiredRestarts retireKey isRetiredStart isDurablyRetired ensureRetiredPersisted log secret authorize periodic adapterFor launchDiagnostic |
| `tmux.js` | 175 | Panes, liveness, raw keys: tmux tmuxPath managed pane sessionName liveTmux isAgentLive liveNativeNames heldNativeNames rawLocked raw rawKeys |
| `startup.js` | 284 | Load and recover: init recoverFromTmux reconcileLostWorkers reconcileLostLeadPanes prepareOfflineHooksForSession prepareOfflineHooks |
| `cleanup.js` | 251 | Remove what ended sessions left: sweepTmp comparisonSourceHeld removeVerifierCheckout retryWindowsRetirement retireVerifierCheckout sweepAgyTools removeMcpConfig comparisonCleanup deferComparisonWorkerCleanup removeWorkerWorktree |
| `uploads.js` | 280 | Uploads and attachments: reserveUpload upload validateUploadSelection requireCompletedHandoff openStoredUpload resolveUploads handoffUploads uploadCaptureSources uploadCredentialPaths openCardSource openAttachmentSource authorizeSpecialAttachment readAttachment copyCardSource copyImage copyFile |
| `succession.js` | 131 | Lead handover and closed input: archiveInputClosed assertSuccessionOpen assertSuccessionInput succession applySuccession |
| `worktrees.js` | 353 | Checkouts and bases: checkoutKey refuseSharedWorktree projectLead createPlanningWorktree removePlanningCheckout sweepPlanningCheckouts createWorktree createMultiWorktree rollbackMulti baseProblem requireBase inRepoQueue startDefault checkoutDefault defaultBranch threadWorktree transferWorkerWorktree |
| `project-tools.js` | 83 | Tool preparation and runs: waitForHarnessInstall getUnityPrep getUvxPrep toolPreparationCommand validProjectToolsState updateProjectTools abortToolRuns |
| `comparison-launch.js` | 264 | Comparison and verifier launch checks: comparisonInput checkPlannedVerifier validateCaptureGrant comparisonPaneMatches hasManagedLaunch replacementWorker checkReplacementWorker confirmComparisonLaunch confirmNativeLaunch verifierLaunchIdentity verifierReplacement comparisonLaunchState comparisonReceipt recoveryLaunchReceipt recordRecoveryRefusal |
| `start.js` | 445 | Admit, settle or cancel a start: start requireStoppedNativeLeads startNamed retireIfUnadmitted finishUnadmittedRetirement settleStart cancelPlanning |
| `launch.js` | 271 | Build and run the launch: commandFor launchEnv manifestFor startIn prepareLaunch |
| `switch.js` | 332 | Account and model switch: assertProtectedIdle switchSession acceptSwitch getSwitchStatus recoverProtectedSwitches runSwitch failedResume |
| `accounts.js` | 171 | Sign-in, quotas, models: checkFreshProviderRunForTerminal modelCatalog admitSplit observeSplitStatus loginRecord startLogin loginPane loginState |
| `status.js` | 209 | Status, versions, previews: sessionList pollStatus readStatus statusInventory status launchPath checkVersion versionGate managedStatus cliStatus preview projects |
| `readiness.js` | 377 | Ready, prompts, fatal exits: readyText dismissSafeOverlay fatalKimi stopFatal checkStartupExit reconcilePiExits checkReady pollReadiness pollTerminalReadiness pollTrust settleUntrackedPromptClear checkPrompt retryPiStartupEnter |
| `turn-activity.js` | 311 | Steps, turns, idle evidence: asideScope bindTranscript pollTurns pollSteps pollInternalAgents readSteps readActivitySample sampleActivity finishActivitySample buildImplicitSourceEvidence reconcileEnrolledInterrupt |
| `compaction.js` | 151 | clearCompactionInput stopCompactionWatcher finishCompaction recoverCompactions watchCompaction compact |
| `message-start.js` | 239 | messageStartFile messageStartRecord indexMessageStart hasMessageStart isWatchedSubmitId messageStartController messageStartKnown withMessageStartLock messageStartRoute messageStartRouteLocked sampleMessageStarts |
| `submit.js` | **581** | Type a message: submit managedSubmit managedRecover prepareStructuredCompletion pollStructuredHooks runSubmit |
| `submit-records.js` | 337 | What happened to a message: legacySubmitPane assertLegacyComposer clearSubmitState confirmLegacyHelperStop dropLegacyAttempt retainedLegacySubmit retainLegacySubmitsOnStop transferLegacyForTypingLocked pruneHistoricalProtectedSubmits getSubmissionStatus |
| `follow-updates.js` | 349 | retainedFollowUpdate updateRetainedFollowUpdate followUpdateResponse checkFollowUpdateEvidence settleFollowUpdatesOnTurnEnd submitFollowUpdate stopFollowUpdate assertFollowUpdateStopTarget admitFollowUpdateStop |
| `stop.js` | 313 | Stop and restart: enterCleanup withCleanupAdmission recoveryStopConfirmed stopForVerifierRecovery stop finalizeConfirmedStop restartSession finishRestartCleanup |
| `archive.js` | 256 | archiveFenced archiveCommit teardownWorktrees archive archiveScope archiveLegacy |
| `transcripts.js` | 158 | copyTranscript sweepCopyHashes copyTranscriptNow transcriptRevision transcriptProof readTranscript transcript |
| `spool.js` | 369 | Deliver to the hub: emitEvent hasSpooledEvent spoolWaiting spool orderTime deliveryId rejectSpool spoolOwner spoolActive drainSpool pendingWorkerReports spoolHeads runSpoolPass retryComparisonWorkerResults relayComparisonWorkerResult drainSpoolNow forwardSession |
| `verifier-stops.js` | 221 | verifierReportCandidate verifierReportRawStops stageRawEvent admitVerifierReportStop settlePausedVerifierStop |
| `hooks.js` | 442 | hook |
| `git.js` | 143 | gitPath mergeInProgress rebaseInProgress gitBusy git gitOperation publishCommittedProgress |
| `handoff.js` | 347 | pushesDrained fetchHandoffBranch handoff handoffAction |
| `update.js` | 95 | updateFile updateState updateServing updateCanonical updateCheck updateApply |

`submit.js` is over 500 because `runSubmit` spans 544 lines (4935-5478).

**Fields.** The constructor still creates the initial state. One `machine/AGENTS.md` line per file names the fields it owns. Fields written by several method files get these owners:

| Fields | Owner | Other writers |
|---|---|---|
| retiredRestarts, durableRetiredRestarts | `state.js` | startup, start, stop, comparison-launch, `native/lifecycle.js:21` |
| archivingThreads, archivedThreads, closingThreads | `archive.js` | startup, handoff, `archive-confirmed.js:72,617,704`, `commands.js:132` |
| cancelledStarts | `start.js` | stop, handoff, `native/lifecycle.js:18`, `archive-confirmed.js:442` |
| startingBranches, startingWorktrees | `worktrees.js` | start |
| submitting, pendingPastes, pendingPasteMeta, legacySubmitClaims | `submit.js` | submit-records; `lead-input.js:1239,1554` for submitting |
| idleSince | `readiness.js` | hooks, submit, tmux, message-start, verifier-stops, `managed-turns.js:274-301` |
| copyHashes | `transcripts.js` | readiness, stop |
| successionAttempts | `succession.js` | startup |
| config | `startup.js` | routes (agent transport), `listen` (bound port) |

`sessions` has no single owner. Records are changed through local aliases in most files and in `lead-input.js` and `native/lead.js:612,645`. `state.js` owns its locks and saving, nothing more.

### S2. Installing methods

Each method file exports one class whose body is the moved methods at their original indentation. `service.js` declares `MachineService` with `constructor` and `listen`, then calls `installMethods(MachineService, [...])` once with every file, listed explicitly and loaded eagerly.

- **Descriptors:** copied with `Reflect.ownKeys`, `getOwnPropertyDescriptor` and `defineProperty`, skipping `constructor`. Methods stay non-enumerable, writable and configurable, so instance stubs and `Object.create` keep working.
- **Duplicates:** a name already on the prototype throws at load, naming file class and method.
- **Refused at load:** accessors, non-function values and static members. The class today has none, and no `super`, private names, `new.target` or module-level `let` (parsed).
- **Not detectable at load:** `super`, instance fields and private names in a method file. A comment in `install.js` forbids them, since they would bind to the wrong class.
- **Strict mode:** class bodies are always strict; every file also starts with `'use strict'`.
- Method files never import each other to call methods; they use `this`. The one exception is the `emitEvent` identity check (S6).

### S3. Breaking up `handle`

`handle` keeps the URL parsing, one `try`, the unchanged `catch`, and this loop:

```js
for (const route of ROUTES) {
  const result = await this[route](context);
  if (result !== NOT_HANDLED) return result;
}
throw Object.assign(new Error('not found'), { status: 404 });
```

`context` is `{ request, response, url, pathBits, planningGitInput }`. Each group destructures what it uses, holds its original `if` statements unchanged and in order, and ends with `return NOT_HANDLED`. `NOT_HANDLED` is a symbol because existing handlers return `undefined` after `send` (545-548), so `undefined` must mean "answered". A matched prefix with no matching inner route still falls through, as now for `/v1/update/`, `aside-turns`, `logins` and `sessions`.

| Order | Group | Base lines | File |
|---:|---|---|---|
| 1 | routeMachine | 8418-8491 | `routes-machine.js` (321) |
| 2 | routeProjectTools | 8492-8559 | same |
| 3 | routeAccounts | 8560-8651 | same |
| 4 | routeThreads | 8652-8746 | `routes-threads.js` (278) |
| 5 | routeSession | 8747-8855 | same |
| 6 | routeLeadInput | 8856-8901 | same |
| 7 | routeHubServices | 8902-8953 | `routes-machine.js` |
| 8 | admitAgentRequest | 8954-8962 | `routes.js` (65), with `handle` |
| 9 | routeAgentFiles | 8963-8985 | `routes-agent.js` (388) |
| 10 | routeAgentCards | 8986-9121 | same |
| 11 | routeAgentTools | 9122-9215 | same |
| 12 | routeAgentRelays | 9216-9284 | same |
| 13 | routeAgentSessions | 9285-9315 | same |

- **Agent gate:** `admitAgentRequest` contains exactly one statement, the `/v1/agent/` block. It refuses by throwing, otherwise returns `NOT_HANDLED`. It must stay before every agent group.
- **Body read once:** the gate stores the body in `context.planningGitInput` (8959). The Git route in group 11 still uses `planningGitInput || await bodyOf(request)` (9215).
- **Errors:** every group is awaited inside the one `try`, so the same `catch` answers.
- **Sizes:** the largest group is `routeAgentCards` at 131 own lines (a warning; the limit is 200).
- **Only timing change:** unmatched groups add a few microtasks before a later route runs. No I/O is added.

### S4. Other long functions

All others move whole. None forces a file over 1,000 lines: `runSubmit`, `hook` (427-line span; its inner callback has 296 own lines and passes under the moved-function rule), `handoffAction` (188 own), `startIn`, `createWorktree`, `start`, `checkReady`, `admitVerifierReportStop`, `init`, `constructor`.

### S5. What stays in `machine/service.js` (275 lines)

The shebang and header comment, `parseArgs`, `constructor`, `listen`, the install call, `require.main`, and the same five exports (9374). Its path stays the entrypoint used by `install.sh:381,471`.

- **ROOT** moves to `constants.js` as `path.resolve(__dirname, '..', '..', '..')`, the same directory.
- **Script paths:** the two `path.join(__dirname, 'lib', ...)` uses (2864, 3322) become `path.join(ROOT, 'machine', 'lib', ...)`, giving the same strings.
- **Lazy requires** inside methods stay lazy, with adjusted paths.
- **Circular load:** `native/lead.js:579` requires `../../service` at call time for `commandAsync`. Leave it: the service is fully loaded by then and still exports it.
- **Module state:** only constants, plus the one `adapters` map, which must be built once in `adapters.js`.
- Eager loading matters: a running service must not load a method file from a newer checkout after a pull.

### S6. Complete list of intended differences

1. Relative `require` paths inside moved bodies.
2. The ROOT expression and the two script paths.
3. `MachineService.prototype.emitEvent` (4058, 7092) becomes `SpoolMethods.prototype.emitEvent`, with `SpoolMethods` required from `./spool`. It is the same function object, so an instance stub still takes the other branch. No repository test replaces the prototype's `emitEvent`.
4. `handle`: the loop, `context`, and the gate's two `planningGitInput` uses.
5. New: `NOT_HANDLED`, `ROUTES`, 13 route methods, `install.js`, imports and exports.

### S7. Compatibility

- **Tests:** `viewer/test/app-verification-options.test.js:10-15` compiles the text of `service.js` to reach `composeRolePrompt`. Replace that with a require of `machine/lib/service/start-options.js`. `project-tools-service.test.js:74` reads `sweepAgyTools.toString()` and passes unchanged.
- **Test map:** add one non-additive entry for `machine/lib/service/**`, listing `machine`, `secret-helper`, `viewer/test/app-send-now.spec.js` and the 22 viewer Node tests the picker selects today for `machine/service.js`. Without it the picker chose only `machine` and `code-checks`, dropping every viewer test. It must be non-additive because names such as `switch.js`, `update.js` and `commands.js` match test basenames, which would suppress the whole-machine fallback. The six existing entries stay. A future viewer test that imports the service must be added by hand.
- **Guide:** 17 references in `recipes`, `handoffs`, `threads`, `pull-requests`, `machines` and `projects-and-tools`. Remap by script from the base line to the moved line, then open each one.
- **Routers and comments:** replace the `service.js` row in `machine/AGENTS.md:9`, add a row per new file, and fix lines 21 and 143. Also `connectors/README.md:347` (recovery sort is now `startup.js`) and the comment at `connectors/contract.js:22`. Leave the comment at `viewer/app/sessions.js:472`, which is out of scope.
- **Install and update:** nothing lists machine files. The updater checks out the whole target and reruns `install.sh`.

### S8. Taking in work from main

Until the pull request merges, generated files are never edited by hand; changes go in `manifest.js` or `split.js`. When main changes `service.js`:
1. merge main, taking main's `service.js` whole;
2. run `split.js`, which stops on any unassigned method, function or constant;
3. assign it, run again, then run `compare.js` against main's version;
4. rerun the guide remap and the picker's commands.

Route groups are anchored by the text of their first condition, not by line number. The gate is pinned to its single statement, and anything after it goes to group 9.

**PR #437** (open, conflicts with main today) adds `sweepHandoffs`, called from `sweepTmp`, and a
`/v1/agent/handoff` route. If it merges first, assign `sweepHandoffs` to `cleanup.js`; the route goes in
`routeAgentFiles` and its allowlist edit in `admitAgentRequest`. If it merges after this change, its
author moves those pieces by hand to the same files. The build never waits for #437.

### S9. Tasks

| # | Objective | Owns | After |
|---|---|---|---|
| T1 | Split script and manifest; run it | `split.js`, `manifest.js`, `machine/service.js`, `machine/lib/service/**` | - |
| T2 | Independent comparison script | `compare.js` | - (parallel with T1) |
| T3 | Installer test, the one test import, test map | `machine/test/service-methods.test.js`, `app-verification-options.test.js`, `test-map.json` | T1 |
| T4 | Guide remap, routers, comments | `docs/guide/`, `machine/AGENTS.md`, `connectors/README.md`, `connectors/contract.js` | T1 |

Only T1 touches `service.js`, so workers never conflict there. T2's author must not see `split.js`. T3 and T4 run in parallel.

### S10. Validation

| Item | Check |
|---|---|
| S1, S3, S5, S6 | `compare.js` against the base passes with only the S6 differences; it fails when one token, one route's order or one import is changed on purpose |
| S1, S4 | `node test-support/code-checks.js --require-all` |
| S2 | `node --test machine/test/service-methods.test.js`: descriptors, duplicate, accessor and static refusals, and `emitEvent` identity. New file because `service.test.js` is frozen at 4,106 lines |
| S3 | `node --test machine/test/multi-repo-workspace.test.js machine/test/planning-sub-lead.test.js machine/test/board-relay.test.js machine/test/switch-http.test.js`; the first covers the planning Git gate (883-889) |
| S5 | `node --test machine/test/harness-install.test.js machine/test/native-providers.test.js` (both start the entrypoint) |
| S7 | `node --test viewer/test/app-verification-options.test.js test-support/test/pick-tests.test.js`; the picker, run on a change to one new file, selects at least today's `service.js` set |

Run `compare.js` and `code-checks.js` with `WHEELCHAIR_LINT_MODULES` set to a `node_modules` folder that
holds `eslint` and `espree`; planning used `/home/collin/.npm/_npx/33bebada849c89f8/node_modules`.
`compare.js` takes `--base <commit>` and reads the base `service.js` with `git show`. If a Python or shell
checker is missing, run without `--require-all` and say which part was skipped; CI runs all of it.

### S11. Proof scripts

Two scripts, kept in `docs/plans/split-machine-service/` (docs are exempt from size and lint checks, `CONTRIBUTING.md:81`):
- `split.js` with `manifest.js`: makes the split from any version of `service.js`.
- `compare.js`: written separately, sharing no code with `split.js`. It parses the base and the result with `espree`, then checks:
  1. every method, function and constant exists exactly once, with the same tokens and comments, ignoring whitespace;
  2. the statements in `handle`'s `try` equal the route groups' statements joined in dispatch order;
  3. every imported name resolves to the same module and export as before;
  4. every difference matches an exact list. An unlisted difference, or a listed one that is absent, fails.

They are evidence for this change, not product tools, and are not run in CI.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | Start an isolated service (own port, state folder and temp root, never the installed one) with one terminal agent and one native agent, using the test fakes. Stop the service process and start it again on the same state folder. Both agents are picked up, and each can be messaged and stopped | planning |

## Review Rounds

### Round 1 — 2026-12-28

**Input:** the Spec at the commit that reserves this round. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

# Session declarations: mechanical inventory

Checked against: `420b4c51699f62dc876ee6b658d4446a2c0179b9` (origin/main). Files covered: `viewer/app/sessions.js`.

The table is a mechanically extracted index, not yet a responsibility inventory. Range is the declaration span; own lines use `parseFunctions` from `test-support/code-size.js`, including its nested-function subtraction. A dash means the declaration is not itself a function. Export detection is textual against the final export object and is not independently validated. Destructured bindings appear as a single declaration.

| Declaration | Lines | Own lines | Mentioned in export object |
|---|---:|---:|---|
| `{ matches, idOnly }` | 2–2 | - | no |
| `crypto` | 5–5 | - | no |
| `connectors` | 6–6 | - | no |
| `{ addCard }` | 7–7 | - | no |
| `{ DESIGNER_FEEDBACK_MARKER, currentLiveLead, resolveLeadRecipient }` | 8–8 | - | no |
| `quiet` | 9–9 | - | no |
| `helperRecovery` | 10–10 | - | no |
| `path` | 11–11 | - | no |
| `{ isDeepStrictEqual }` | 12–12 | - | no |
| `{ appError, refusal, isAgentRefusal }` | 13–13 | - | no |
| `{ special }` | 14–14 | - | no |
| `{ outOfDate }` | 15–15 | - | no |
| `planning` | 16–16 | - | no |
| `comparisonWorkflow` | 17–17 | - | no |
| `comparisonFallback` | 18–18 | - | no |
| `{ isPlanningNotice }` | 19–19 | - | no |
| `{ placementRequest }` | 20–20 | - | no |
| `settingsStore` | 21–21 | - | no |
| `projectLead` | 22–22 | - | no |
| `{ isMultiRepoThread, primaryRepo }` | 23–23 | - | no |
| `usage` | 24–24 | - | no |
| `balancer` | 25–25 | - | no |
| `{ chooseSwitch, slotFor, reviewFamilies }` | 26–26 | - | no |
| `{ PROVIDERS, cliOf, providerOf }` | 27–27 | - | no |
| `leadRecovery` | 28–28 | - | no |
| `followThrough` | 29–29 | - | no |
| `turnInput` | 30–30 | - | no |
| `{ publicContext, publicSteps }` | 31–31 | - | no |
| `leadInput` | 32–32 | - | no |
| `succession` | 33–33 | - | no |
| `agyPlacement` | 34–34 | - | no |
| `{ PHYSICAL_PROVIDER, PHYSICAL_CLI, poolForModel, selectionKeyForPool }` | 35–35 | - | no |
| `{ nowIso, sanitizeHookTiming, createAsyncTraceLogger, resolveHookProvider, isTimingConsistent }` | 36–36 | - | no |
| `validPool` | 38–38 | 1 | no |
| `splitStart` | 41–41 | 1 | no |
| `quotaPending` | 42–42 | - | no |
| `splitProvider` | 43–43 | 1 | no |
| `UUID_RE` | 44–44 | - | no |
| `defaultTraceLogger` | 45–45 | - | no |
| `traceLoggerFor` | 46–48 | 3 | no |
| `isConsistentTiming` | 49–55 | 7 | no |
| `emitAppliedTrace` | 56–70 | 15 | no |
| `COMPACT_HOLD_TIMEOUT_MS` | 71–71 | - | yes |
| `KINDS` | 72–72 | - | no |
| `counts` | 73–73 | 1 | no |
| `launchDiffers` | 74–76 | 3 | no |
| `running` | 77–77 | 1 | no |
| `trimSteps` | 78–84 | 7 | no |
| `thinkingSince` | 85–89 | 5 | no |
| `countThinking` | 90–92 | 3 | no |
| `beginTurn` | 93–101 | 9 | yes |
| `closeSteps` | 102–105 | 4 | no |
| `closePrivateSpan` | 107–110 | 4 | no |
| `noteVisibility` | 111–116 | 6 | yes |
| `privateStep` | 117–129 | 7 | no |
| `endTurn` | 130–140 | 11 | yes |
| `activityEvent` | 141–184 | 44 | no |
| `resolveModel` | 188–201 | 14 | yes |
| `resolveScout` | 203–218 | 16 | yes |
| `SESSION_ROLES` | 220–229 | - | yes |
| `ALLOWED_START` | 231–234 | - | yes |
| `PROJECT_TOOLS_TITLE` | 238–238 | - | no |
| `projectToolProblems` | 239–246 | 8 | no |
| `applyProjectTools` | 247–265 | 19 | yes |
| `refreshProjectTools` | 266–301 | 36 | yes |
| `REFUSAL_RECOVERY_SOURCE` | 303–303 | - | no |
| `EMPTY_TURN_RECOVERY_SOURCE` | 304–304 | - | no |
| `REFUSAL_CONTEXT_TOOLS` | 305–305 | - | no |
| `emptyTurnFollowUpText` | 307–309 | 3 | no |
| `refusalFollowUpText` | 311–326 | 14 | no |
| `isRealQueuedInput` | 328–333 | 6 | no |
| `isPinnedQueueEntry` | 335–340 | 6 | no |
| `dropUnpinnedRefusalFollowUps` | 342–351 | 10 | no |
| `isPublicEntry` | 353–353 | 1 | no |
| `refusedBeforeTypingWrite` | 355–359 | 5 | no |
| `publicQueueEntry` | 361–373 | 13 | no |
| `publicQueues` | 375–383 | 5 | yes |
| `publicSession` | 385–431 | 43 | yes |
| `isCodexSession` | 433–436 | 4 | no |
| `isManagedTurnEligibleSession` | 438–440 | 3 | no |
| `newSessionName` | 442–451 | 10 | yes |
| `checkEffort` | 454–468 | 15 | no |
| `START_TIMEOUT_MS` | 474–474 | - | no |
| `assertLaunchQuota` | 475–483 | 9 | no |
| `recordStartFailure` | 485–491 | 7 | yes |
| `invalidateNativeProgram` | 493–496 | 4 | no |
| `startOnMachine` | 498–515 | 18 | yes |
| `UNANSWERED` | 520–520 | - | no |
| `adoptLeadReceipt` | 521–545 | 25 | yes |
| `baseField` | 547–550 | 4 | no |
| `hasChosenBase` | 551–551 | 1 | no |
| `hasUnansweredBuild` | 552–554 | 3 | no |
| `isBuildChild` | 556–558 | 3 | no |
| `assertBuildStarter` | 560–564 | 5 | no |
| `standaloneBuild` | 566–568 | 3 | no |
| `WAIT_FIELDS` | 571–571 | - | no |
| `setWaitDetail` | 572–577 | 6 | yes |
| `clearWait` | 578–580 | 3 | yes |
| `SPLIT_TUPLE` | 583–583 | - | no |
| `dispatchAttempt` | 584–584 | 1 | no |
| `frozenTuple` | 586–589 | 4 | no |
| `splitPlacement` | 591–602 | 12 | no |
| `retireSplitStart` | 606–615 | 10 | no |
| `splitTargetGate` | 619–626 | 8 | yes |
| `admittedSplitReceipt` | 630–647 | 16 | yes |
| `holdSplitStart` | 650–656 | 7 | no |
| `heldSplitStart` | 659–662 | 4 | no |
| `resumeSplitStart` | 668–737 | 70 | no |
| `projectLeadStart` | 740–746 | 3 | no |
| `pendingNativeRole` | 750–750 | 1 | no |
| `resumeUnanswered` | 752–829 | 71 | yes |
| `applyProjectLeadCapabilities` | 831–836 | 6 | yes |
| `adoptUnanswered` | 838–877 | 40 | no |
| `helperEligible` | 879–879 | 1 | no |
| `HELPER_PROVIDER_ERROR` | 880–880 | - | no |
| `sessionProject` | 882–890 | 9 | yes |
| `checkWorkerTier` | 892–899 | 8 | no |
| `choosePlacement` | 901–906 | 6 | no |
| `replacementPlacement` | 908–950 | 43 | yes |
| `preparePlacement` | 952–1049 | 98 | yes |
| `buildStartBody` | 1051–1109 | 57 | yes |
| `checkedBuildStart` | 1111–1115 | 5 | no |
| `provisionBuild` | 1117–1122 | 6 | no |
| `comparisonPlan` | 1124–1129 | 6 | no |
| `assertWorkerTask` | 1131–1152 | 22 | no |
| `bindComparisonChild` | 1154–1169 | 16 | no |
| `restoreLeadSelection` | 1171–1178 | 8 | no |
| `startSession` | 1180–1193 | 14 | yes |
| `startSessionAttempt` | 1195–1504 | 276 | no |
| `finishStart` | 1506–1605 | 100 | no |
| `deliverReport` | 1609–1695 | 82 | no |
| `settleMatchedReport` | 1699–1716 | 18 | yes |
| `markIdleIfFresh` | 1720–1725 | 6 | yes |
| `session` | 1727–1731 | 5 | yes |
| `restoreUnresolvedEntriesToOriginals` | 1733–1783 | 51 | yes |
| `refreshRestartContextEntry` | 1785–1807 | 23 | yes |
| `isUnresolvedPinnedEntry` | 1809–1814 | 6 | no |
| `enqueue` | 1816–1870 | 55 | yes |
| `needsRestartEndEvidence` | 1872–1877 | 6 | no |
| `isCompacting` | 1879–1885 | 7 | yes |
| `held` | 1886–1888 | 3 | no |
| `isLegacyAmbiguousHead` | 1890–1897 | 8 | no |
| `isDefiniteLegacyPreEffectError` | 1899–1911 | 13 | no |
| `deliveryBlockReason` | 1914–1960 | 47 | yes |
| `canDeliver` | 1962–1964 | 3 | yes |
| `hasNativeUsageHold` | 1966–1969 | 4 | no |
| `restoreNativeUsageDeadline` | 1971–1980 | 10 | no |
| `LIMIT_ROOM_MS` | 1983–1983 | - | no |
| `limitRoomAsked` | 1984–1984 | - | no |
| `limitRoomDue` | 1985–1994 | 10 | no |
| `checkNativeUsageHold` | 1996–2015 | 20 | no |
| `settleExpiredLimit` | 2017–2037 | 21 | yes |
| `isValidGeneration` | 2039–2041 | 3 | no |
| `canRecover` | 2043–2067 | 25 | no |
| `recoverManagedTurn` | 2069–2091 | 23 | no |
| `splitStates` | 2096–2096 | - | no |
| `MAX_ORDINARY_WAKES` | 2097–2097 | - | no |
| `splitState` | 2098–2102 | 5 | no |
| `publishSubmission` | 2104–2112 | 9 | no |
| `enrolledAccountLimit` | 2114–2120 | 7 | no |
| `deliverEnrolled` | 2122–2339 | 203 | no |
| `applyEnrolledResult` | 2343–2500 | 158 | no |
| `splitFence` | 2505–2527 | 23 | no |
| `runSplitJob` | 2531–2573 | 15 | no |
| `selectTurnInput` | 2575–2577 | 3 | no |
| `collectTurnInput` | 2579–2597 | 19 | no |
| `wakeOrdinary` | 2600–2639 | 15 | yes |
| `isFollowUpdateDispatching` | 2641–2645 | 5 | yes |
| `releaseTransferred` | 2649–2657 | 9 | yes |
| `retryHeadIdentity` | 2659–2664 | 6 | yes |
| `retryOrdinaryHead` | 2667–2678 | 4 | yes |
| `retryRosterReadiness` | 2680–2697 | 9 | yes |
| `deliverInitialization` | 2699–2735 | 37 | yes |
| `filterDeliveryHead` | 2737–2773 | 37 | no |
| `hasSuccessionWork` | 2775–2779 | 5 | yes |
| `activeWatchCalls` | 2781–2781 | - | no |
| `watchedRoute` | 2783–2786 | 4 | no |
| `messageStartCapability` | 2788–2801 | 14 | no |
| `watchPolicy` | 2803–2854 | 8 | no |
| `releaseWatchBusy` | 2856–2860 | 5 | no |
| `tickMessageStart` | 2862–2895 | 22 | no |
| `startWatchedDelivery` | 2897–2920 | 19 | no |
| `deliver` | 2922–3205 | 268 | yes |
| `performLegacySubmit` | 3207–3244 | 38 | no |
| `applyLegacyResult` | 3246–3458 | 213 | no |
| `applyFirstDeliveryEffects` | 3460–3474 | 15 | no |
| `recordDelivery` | 3476–3515 | 40 | no |
| `isTakeBackableUserEntry` | 3517–3525 | 9 | yes |
| `takeBack` | 3527–3615 | 89 | yes |
| `requestSendNow` | 3622–3658 | 6 | yes |
| `sendNow` | 3661–3668 | 8 | yes |
| `prioritize` | 3670–3730 | 61 | no |
| `CARRY_ON` | 3732–3732 | - | no |
| `restoreSwitchLimit` | 3733–3736 | 4 | no |
| `rollbackOrdinarySwitch` | 3737–3756 | 20 | no |
| `requestSwitch` | 3757–3782 | 2 | no |
| `requestCompact` | 3783–3805 | 9 | no |
| `hasUntrackedStartupTurn` | 3807–3812 | 6 | no |
| `matchesStartupCompletion` | 3814–3818 | 5 | no |
| `event` | 3820–4750 | 893 | yes |
| `verificationOpen` | 4752–4771 | 3 | yes |
| `applyOmissionReceipt` | 4773–4801 | 29 | no |
| `confirmSlot2Stopped` | 4803–4816 | 14 | no |
| `deliverComparisonOmission` | 4818–4826 | 9 | no |
| `verificationOmit` | 4828–4882 | 17 | yes |
| `recoveryForStart` | 4885–4901 | 17 | yes |
| `prepareRecovery` | 4903–4926 | 24 | yes |
| `exactRecoveryReceipt` | 4928–4930 | 3 | no |
| `dispatchRecovery` | 4931–4940 | 10 | yes |
| `applyStagedRecovery` | 4941–4949 | 7 | no |
| `settleRecovery` | 4950–4984 | 35 | yes |
| `replayRecoveryStarts` | 4985–4998 | 5 | yes |
| `verificationSettle` | 4999–5021 | 15 | yes |
| `sessionRequest` | 5023–5175 | 147 | yes |
| `replacedWorker` | 5179–5211 | 25 | no |
| `stopSession` | 5213–5244 | 32 | no |
| `legacyStopNeedsProof` | 5248–5254 | 7 | no |
| `exactStopped` | 5256–5260 | 5 | yes |
| `confirmOriginalStopped` | 5262–5265 | 4 | yes |
| `stopManagedSession` | 5269–5318 | 40 | yes |
| `stopHelperWithRoster` | 5320–5334 | 15 | no |
| `finishManagedStop` | 5336–5367 | 32 | no |
| `liveNames` | 5372–5378 | 7 | no |
| `notifyEnded` | 5380–5401 | 22 | yes |
| `cancelPostVerifySessions` | 5403–5413 | 2 | yes |
| `needsQueueRetry` | 5415–5445 | 11 | yes |
| `needsPostVerifyCancel` | 5447–5449 | 3 | yes |
| `readThreadForWork` | 5451–5465 | 15 | no |
| `readSnapshotForWork` | 5467–5481 | 15 | no |
| `recoverRosterReady` | 5483–5519 | 37 | no |
| `rosterWork` | 5524–5524 | - | no |
| `MAX_ROSTER_SLOTS` | 5525–5525 | - | no |
| `pollDead` | 5526–5679 | 16 | yes |
| `awaitingWaitingReceipt` | 5681–5681 | 1 | yes |
| `retryWaiting` | 5683–5758 | 27 | yes |
| `releaseLimits` | 5759–5774 | 2 | yes |
| `tryDeferredAutoSwitch` | 5776–5790 | 15 | no |
| `migrateSettledEndedLeadQueues` | 5792–5826 | 35 | yes |
| `retirementFenced` | 5828–5834 | 7 | no |
| `reconcileLeadThread` | 5836–5950 | 96 | yes |
| `reconcileStartup` | 5952–5967 | 8 | yes |
| `comparisonAttemptsToClose` | 5969–5980 | 4 | no |
| `closeComparisonAttempts` | 5982–6003 | 3 | no |
| `retryVerifierRegistrations` | 6006–6044 | 10 | no |
| `retryComparisonOmissions` | 6046–6088 | 17 | no |
| `queueRetrySlots` | 6092–6092 | - | no |
| `MAX_QUEUE_RETRY_SLOTS` | 6093–6093 | - | no |
| `retryQueues` | 6094–6189 | 11 | yes |

## Not checked

- Responsibilities and export status were not checked for every declaration; nested callback sizes are omitted.

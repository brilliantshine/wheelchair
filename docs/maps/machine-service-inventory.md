# Machine service responsibility inventory

Checked against `f162597af9e8683e210752707db4bec2f9ab6788`; source `machine/service.js`. Groups are location-based candidate areas, not proposed modules. Own lines follow `test-support/code-size.js`; totals sum own lines and omit nested function bodies.

## Module helpers: 44 functions, 322 own lines

| Function | Line | Own lines |
|---|---:|---:|
| stripAnsi | 31 | 5 |
| defaultAccount | 61 | 1 |
| listWords | 63 | 1 |
| machineKeyedTools | 65 | 6 |
| threadName | 102 | 1 |
| uploadName | 103 | 7 |
| validSlug | 112 | 1 |
| storedName | 113 | 1 |
| planFiles | 115 | 66 |
| normalizeGithubOrigin | 268 | 5 |
| die | 275 | 1 |
| safeName | 276 | 4 |
| accountDir | 280 | 9 |
| json | 289 | 1 |
| mkdir | 290 | 1 |
| atomicWrite | 291 | 6 |
| readJson | 297 | 4 |
| sentBase | 302 | 5 |
| prBaseArgs | 308 | 14 |
| publicSession | 322 | 10 |
| paneSnapshot | 332 | 18 |
| isProtectedSubmit | 350 | 3 |
| consumedStructuredSubmission | 353 | 18 |
| legacyAttempt | 371 | 3 |
| legacySubmission | 374 | 9 |
| legacyTransferResult | 383 | 3 |
| submitBinding | 386 | 3 |
| sameSubmitBinding | 389 | 3 |
| textDigest | 392 | 1 |
| submitEvidence | 394 | 1 |
| recordSessionSubmit | 395 | 6 |
| command | 401 | 10 |
| gitIdentityArgs | 413 | 4 |
| commandAsync | 419 | 2 |
| linkInstalledPackages | 439 | 26 |
| isSafeEffort | 468 | 1 |
| composeRolePrompt | 477 | 22 |
| startOptions | 500 | 12 |
| shellQuote | 512 | 1 |
| maybeTailscaleIp | 513 | 9 |
| parseArgs | 522 | 10 |
| bodyOf | 532 | 2 |
| send | 545 | 4 |
| requestJson | 549 | 2 |

## Core state and uploads: 35 functions, 423 own lines

| Function | Line | Own lines |
|---|---:|---:|
| waitForHarnessInstall | 581 | 6 |
| constructor | 588 | 130 |
| hasSpooledEvent | 724 | 12 |
| checkFreshProviderRunForTerminal | 737 | 41 |
| getUnityPrep | 779 | 4 |
| getUvxPrep | 784 | 5 |
| withThreadLock | 790 | 12 |
| persistArchiveMarkers | 802 | 6 |
| persistSuccession | 808 | 6 |
| archiveInputClosed | 814 | 4 |
| assertSuccessionOpen | 818 | 5 |
| assertSuccessionInput | 823 | 10 |
| succession | 833 | 12 |
| applySuccession | 845 | 21 |
| persistRetiredRestarts | 934 | 5 |
| retireKey | 944 | 1 |
| isRetiredStart | 945 | 1 |
| isDurablyRetired | 946 | 1 |
| ensureRetiredPersisted | 947 | 9 |
| reserveUpload | 961 | 18 |
| upload | 982 | 11 |
| validateUploadSelection | 1016 | 3 |
| requireCompletedHandoff | 1019 | 6 |
| openStoredUpload | 1025 | 11 |
| resolveUploads | 1036 | 4 |
| handoffUploads | 1050 | 8 |
| uploadCaptureSources | 1124 | 7 |
| uploadCredentialPaths | 1133 | 8 |
| openCardSource | 1141 | 14 |
| openAttachmentSource | 1155 | 14 |
| authorizeSpecialAttachment | 1169 | 18 |
| readAttachment | 1187 | 3 |
| copyCardSource | 1190 | 2 |
| copyImage | 1219 | 4 |
| copyFile | 1223 | 1 |

## Startup and recovery: 19 functions, 345 own lines

| Function | Line | Own lines |
|---|---:|---:|
| init | 1224 | 106 |
| liveTmux | 1355 | 7 |
| isAgentLive | 1362 | 11 |
| liveNativeNames | 1373 | 7 |
| heldNativeNames | 1380 | 9 |
| sweepTmp | 1389 | 34 |
| comparisonSourceHeld | 1435 | 7 |
| removeVerifierCheckout | 1442 | 13 |
| retryWindowsRetirement | 1459 | 4 |
| retireVerifierCheckout | 1473 | 6 |
| sweepAgyTools | 1479 | 49 |
| recoverFromTmux | 1549 | 27 |
| withSessionLock | 1576 | 7 |
| withHookLock | 1583 | 12 |
| getManagedTurnKey | 1595 | 9 |
| persistSessions | 1620 | 11 |
| log | 1635 | 1 |
| secret | 1636 | 4 |
| authorize | 1640 | 21 |

## Tmux and worktrees: 20 functions, 234 own lines

| Function | Line | Own lines |
|---|---:|---:|
| tmux | 1671 | 25 |
| managed | 1701 | 8 |
| pane | 1711 | 6 |
| sessionName | 1717 | 7 |
| checkoutKey | 1724 | 3 |
| refuseSharedWorktree | 1730 | 5 |
| projectLead | 1743 | 1 |
| createPlanningWorktree | 1744 | 14 |
| removePlanningCheckout | 1765 | 6 |
| sweepPlanningCheckouts | 1775 | 7 |
| cancelPlanning | 1783 | 34 |
| createWorktree | 1817 | 57 |
| createMultiWorktree | 1983 | 27 |
| rollbackMulti | 2043 | 6 |
| baseProblem | 2050 | 5 |
| requireBase | 2055 | 4 |
| inRepoQueue | 2059 | 7 |
| startDefault | 2068 | 3 |
| checkoutDefault | 2072 | 1 |
| defaultBranch | 2073 | 8 |

## Launch preparation: 26 functions, 378 own lines

| Function | Line | Own lines |
|---|---:|---:|
| toolPreparationCommand | 2081 | 1 |
| commandFor | 2082 | 6 |
| threadWorktree | 2089 | 10 |
| tmuxPath | 2099 | 1 |
| validProjectToolsState | 2100 | 5 |
| updateProjectTools | 2105 | 40 |
| comparisonInput | 2152 | 38 |
| checkPlannedVerifier | 2190 | 26 |
| validateCaptureGrant | 2221 | 25 |
| comparisonPaneMatches | 2260 | 6 |
| hasManagedLaunch | 2266 | 4 |
| replacementWorker | 2270 | 4 |
| checkReplacementWorker | 2284 | 11 |
| transferWorkerWorktree | 2299 | 5 |
| confirmComparisonLaunch | 2304 | 4 |
| confirmNativeLaunch | 2308 | 4 |
| verifierLaunchIdentity | 2312 | 4 |
| verifierReplacement | 2316 | 7 |
| comparisonLaunchState | 2323 | 19 |
| comparisonReceipt | 2342 | 34 |
| recoveryLaunchReceipt | 2377 | 6 |
| recordRecoveryRefusal | 2384 | 22 |
| modelCatalog | 2407 | 9 |
| admitSplit | 2416 | 23 |
| retireIfUnadmitted | 2443 | 39 |
| finishUnadmittedRetirement | 2482 | 25 |

## Launch and switch: 14 functions, 741 own lines (over 500)

| Function | Line | Own lines |
|---|---:|---:|
| start | 2507 | 100 |
| requireStoppedNativeLeads | 2659 | 5 |
| startNamed | 2668 | 100 |
| launchEnv | 2779 | 9 |
| startIn | 2788 | 156 |
| assertProtectedIdle | 2959 | 46 |
| manifestFor | 3007 | 3 |
| switchSession | 3010 | 12 |
| acceptSwitch | 3022 | 81 |
| getSwitchStatus | 3103 | 18 |
| recoverProtectedSwitches | 3121 | 54 |
| runSwitch | 3186 | 81 |
| failedResume | 3267 | 11 |
| prepareLaunch | 3278 | 65 |

## Readiness and activity: 41 functions, 527 own lines (over 500)

| Function | Line | Own lines |
|---|---:|---:|
| readyText | 3343 | 3 |
| emitEvent | 3347 | 8 |
| fatalKimi | 3355 | 4 |
| removeMcpConfig | 3359 | 5 |
| abortToolRuns | 3364 | 1 |
| dismissSafeOverlay | 3365 | 23 |
| clearSubmitState | 3388 | 5 |
| confirmLegacyHelperStop | 3393 | 11 |
| stopFatal | 3404 | 24 |
| asideScope | 3430 | 18 |
| archiveFenced | 3448 | 1 |
| adapterFor | 3449 | 1 |
| bindTranscript | 3450 | 1 |
| spoolWaiting | 3451 | 1 |
| periodic | 3453 | 3 |
| reconcileLostWorkers | 3462 | 11 |
| pollTurns | 3484 | 4 |
| pollSteps | 3488 | 4 |
| pollInternalAgents | 3492 | 29 |
| readSteps | 3525 | 6 |
| checkReady | 3569 | 120 |
| pollReadiness | 3691 | 14 |
| pollTerminalReadiness | 3705 | 10 |
| readActivitySample | 3777 | 12 |
| sampleActivity | 3791 | 3 |
| finishActivitySample | 3794 | 6 |
| buildImplicitSourceEvidence | 3850 | 53 |
| reconcileEnrolledInterrupt | 3903 | 4 |
| reconcileLostLeadPanes | 3970 | 11 |
| pollTrust | 4006 | 5 |
| settleUntrackedPromptClear | 4013 | 2 |
| checkPrompt | 4033 | 9 |
| retryPiStartupEnter | 4072 | 9 |
| clearCompactionInput | 4095 | 10 |
| stopCompactionWatcher | 4117 | 4 |
| finishCompaction | 4121 | 9 |
| prepareOfflineHooksForSession | 4130 | 20 |
| prepareOfflineHooks | 4150 | 20 |
| recoverCompactions | 4170 | 8 |
| watchCompaction | 4178 | 6 |
| compact | 4207 | 29 |

## Message and submit: 34 functions, 586 own lines (over 500)

| Function | Line | Own lines |
|---|---:|---:|
| messageStartFile | 4276 | 3 |
| messageStartRecord | 4279 | 11 |
| indexMessageStart | 4290 | 5 |
| hasMessageStart | 4295 | 3 |
| isWatchedSubmitId | 4298 | 8 |
| messageStartController | 4306 | 17 |
| messageStartKnown | 4438 | 5 |
| withMessageStartLock | 4443 | 7 |
| messageStartRoute | 4450 | 3 |
| messageStartRouteLocked | 4453 | 11 |
| sampleMessageStarts | 4485 | 11 |
| legacySubmitPane | 4502 | 10 |
| assertLegacyComposer | 4512 | 24 |
| dropLegacyAttempt | 4536 | 3 |
| retainedLegacySubmit | 4539 | 5 |
| retainedFollowUpdate | 4544 | 5 |
| updateRetainedFollowUpdate | 4549 | 10 |
| retainLegacySubmitsOnStop | 4559 | 24 |
| transferLegacyForTypingLocked | 4585 | 50 |
| followUpdateResponse | 4635 | 15 |
| pruneHistoricalProtectedSubmits | 4650 | 35 |
| checkFollowUpdateEvidence | 4685 | 59 |
| settleFollowUpdatesOnTurnEnd | 4744 | 25 |
| submitFollowUpdate | 4769 | 26 |
| submit | 4915 | 5 |
| managedSubmit | 4923 | 3 |
| managedRecover | 4926 | 3 |
| prepareStructuredCompletion | 4929 | 3 |
| pollStructuredHooks | 4932 | 3 |
| runSubmit | 4935 | 76 |
| getSubmissionStatus | 5479 | 88 |
| rawLocked | 5634 | 17 |
| raw | 5651 | 3 |
| rawKeys | 5654 | 10 |

## Stop and archive: 20 functions, 339 own lines

| Function | Line | Own lines |
|---|---:|---:|
| enterCleanup | 5707 | 7 |
| withCleanupAdmission | 5714 | 4 |
| recoveryStopConfirmed | 5719 | 6 |
| stopForVerifierRecovery | 5725 | 4 |
| stopFollowUpdate | 5761 | 11 |
| assertFollowUpdateStopTarget | 5794 | 7 |
| admitFollowUpdateStop | 5801 | 36 |
| settleStart | 5837 | 57 |
| stop | 5895 | 21 |
| finalizeConfirmedStop | 5987 | 28 |
| restartSession | 6015 | 46 |
| finishRestartCleanup | 6086 | 10 |
| gitPath | 6142 | 4 |
| mergeInProgress | 6146 | 4 |
| rebaseInProgress | 6150 | 2 |
| archiveCommit | 6157 | 24 |
| teardownWorktrees | 6184 | 19 |
| archive | 6248 | 17 |
| archiveScope | 6266 | 14 |
| archiveLegacy | 6280 | 18 |

## Transcripts and spool: 20 functions, 329 own lines

| Function | Line | Own lines |
|---|---:|---:|
| copyTranscript | 6400 | 9 |
| sweepCopyHashes | 6409 | 4 |
| copyTranscriptNow | 6413 | 65 |
| transcriptRevision | 6478 | 3 |
| transcriptProof | 6481 | 12 |
| readTranscript | 6493 | 35 |
| transcript | 6528 | 12 |
| spool | 6540 | 18 |
| orderTime | 6560 | 4 |
| deliveryId | 6564 | 4 |
| rejectSpool | 6568 | 8 |
| spoolOwner | 6576 | 6 |
| spoolActive | 6582 | 5 |
| drainSpool | 6587 | 8 |
| pendingWorkerReports | 6596 | 5 |
| spoolHeads | 6603 | 27 |
| runSpoolPass | 6635 | 16 |
| retryComparisonWorkerResults | 6690 | 1 |
| relayComparisonWorkerResult | 6691 | 8 |
| drainSpoolNow | 6732 | 79 |

## Hooks and verifier reports: 6 functions, 257 own lines

| Function | Line | Own lines |
|---|---:|---:|
| verifierReportCandidate | 6821 | 26 |
| verifierReportRawStops | 6848 | 21 |
| stageRawEvent | 6874 | 11 |
| admitVerifierReportStop | 6888 | 130 |
| settlePausedVerifierStop | 7019 | 14 |
| hook | 7034 | 55 |

## Git, status and handoff: 32 functions, 708 own lines (over 500)

| Function | Line | Own lines |
|---|---:|---:|
| comparisonCleanup | 7460 | 3 |
| deferComparisonWorkerCleanup | 7468 | 25 |
| removeWorkerWorktree | 7494 | 40 |
| gitBusy | 7539 | 1 |
| git | 7540 | 8 |
| gitOperation | 7553 | 65 |
| publishCommittedProgress | 7637 | 19 |
| launchDiagnostic | 7656 | 6 |
| forwardSession | 7662 | 43 |
| loginRecord | 7711 | 16 |
| startLogin | 7727 | 20 |
| loginPane | 7747 | 8 |
| loginState | 7755 | 30 |
| sessionList | 7787 | 4 |
| observeSplitStatus | 7799 | 9 |
| pollStatus | 7808 | 10 |
| readStatus | 7818 | 16 |
| statusInventory | 7847 | 25 |
| status | 7872 | 16 |
| checkStartupExit | 7888 | 7 |
| reconcilePiExits | 7895 | 4 |
| launchPath | 7899 | 1 |
| checkVersion | 7900 | 1 |
| versionGate | 7901 | 8 |
| managedStatus | 7909 | 10 |
| cliStatus | 7919 | 12 |
| preview | 7934 | 7 |
| projects | 7959 | 32 |
| pushesDrained | 7997 | 5 |
| fetchHandoffBranch | 8002 | 12 |
| handoff | 8014 | 57 |
| handoffAction | 8100 | 188 |

## Update and HTTP: 7 functions, 940 own lines (over 500)

| Function | Line | Own lines |
|---|---:|---:|
| updateFile | 8331 | 1 |
| updateState | 8332 | 13 |
| updateServing | 8345 | 3 |
| updateCanonical | 8348 | 4 |
| updateCheck | 8352 | 45 |
| updateApply | 8397 | 16 |
| handle | 8413 | 858 |

## Listen: 1 functions, 29 own lines

| Function | Line | Own lines |
|---|---:|---:|
| listen | 9328 | 29 |


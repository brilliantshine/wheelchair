# Machine service shared state

Checked against `6f25a05755ea52d8dfaad79ad7d024495d552aef`; source `machine/service.js`. This syntactic inventory scans every direct `this.name` outside names declared as methods. Writes include direct assignments and common collection mutations; indirect aliases, passing a field to another module and object mutation by a callee require manual tracing. Constructor locations are initialization candidates, not a claim that no other initialization exists. Groups match the responsibility inventory.

| Field | Constructor lines | Other write lines | Read groups | Write groups | Flags |
|---|---|---|---|---|---|
| acceptedSubmits | 642 | 4944, 5007 | Readiness and activity; Message and submit | Core state and uploads; Message and submit | multiple writer groups |
| activeSpoolThreads | — | 6583, 6584 | Transcripts and spool | Transcripts and spool |  |
| activity | 639 | — | Tmux and worktrees; Readiness and activity; Message and submit; Git, status and handoff | Core state and uploads |  |
| agentTransportLock | 622 | 8453 | Update and HTTP | Core state and uploads; Update and HTTP | multiple writer groups; coordination: inspect |
| agyToolsTimer | — | 1348 | Startup and recovery; Listen | Startup and recovery | coordination: inspect |
| archiveConfirmed | 694 | — | Core state and uploads; Startup and recovery; Readiness and activity; Stop and archive; Hooks and verifier reports; Git, status and handoff; Update and HTTP; Listen | Core state and uploads |  |
| archivedThreads | 686 | 1270, 6381, 8228 | Core state and uploads; Launch and switch; Message and submit; Git, status and handoff | Core state and uploads; Startup and recovery; Stop and archive; Git, status and handoff | multiple writer groups |
| archiveFault | — | — | Stop and archive | — |  |
| archiveMarkersPath | 684 | — | Core state and uploads; Startup and recovery | Core state and uploads |  |
| archiveMarkerWrites | 687 | 805 | Core state and uploads | Core state and uploads |  |
| archiveTimer | — | 9356 | Listen | Listen | coordination: inspect |
| archivingThreads | 685 | 1269, 6303, 6390, 8227 | Core state and uploads; Launch and switch; Message and submit; Git, status and handoff | Core state and uploads; Startup and recovery; Stop and archive; Git, status and handoff | multiple writer groups |
| asideTurns | 624 | — | Startup and recovery; Stop and archive; Update and HTTP | Core state and uploads |  |
| branchRenameLimitMs | 589 | — | Update and HTTP | Core state and uploads |  |
| cancelledStarts | 658 | 2657, 5897, 6092, 6132, 8241 | Launch preparation; Launch and switch | Core state and uploads; Launch and switch; Stop and archive; Git, status and handoff | multiple writer groups |
| cardSpoolTime | — | 6561 | Transcripts and spool | Transcripts and spool |  |
| cardTimeoutMs | 636 | — | Transcripts and spool; Update and HTTP | Core state and uploads |  |
| closingThreads | 683 | 6395, 6395 | Core state and uploads; Launch and switch; Message and submit; Stop and archive | Core state and uploads; Stop and archive | multiple writer groups |
| codexStepChunkSize | 654 | — | Readiness and activity | Core state and uploads |  |
| commands | 695 | — | Startup and recovery; Stop and archive; Update and HTTP; Listen | Core state and uploads |  |
| commandTimer | — | 9352 | Listen | Listen | coordination: inspect |
| compactIdleWaitMs | — | — | Readiness and activity | — |  |
| compactionWatchers | 642 | 4119, 4179, 4181 | Readiness and activity; Listen | Core state and uploads; Readiness and activity | multiple writer groups; coordination: inspect |
| compactPollMs | — | — | Readiness and activity | — |  |
| compactTimeoutMs | — | — | Readiness and activity | — |  |
| comparison | 690 | — | Startup and recovery; Launch preparation; Stop and archive; Transcripts and spool; Git, status and handoff; Update and HTTP; Listen | Core state and uploads |  |
| comparisonTimer | — | 9337 | Listen | Listen | coordination: inspect |
| comparisonWorkerRelays | — | 6692 | — | Transcripts and spool |  |
| config | 620 | 1229, 1232, 1235, 1236, 1237, 8451, 9334 | Core state and uploads; Startup and recovery; Launch and switch; Transcripts and spool; Git, status and handoff; Update and HTTP; Listen | Core state and uploads; Startup and recovery; Update and HTTP; Listen | multiple writer groups |
| configPath | 617 | — | Startup and recovery; Update and HTTP | Core state and uploads |  |
| copyHashes | — | 3356, 5973, 6004, 6411, 6414, 6440, 6459, 6467 | Transcripts and spool | Readiness and activity; Stop and archive; Transcripts and spool | multiple writer groups |
| copyHashesTimer | — | 1350 | Startup and recovery; Listen | Startup and recovery | coordination: inspect |
| copying | — | 6401, 6405, 6406 | Transcripts and spool | Transcripts and spool |  |
| drains | 678 | — | — | Core state and uploads |  |
| durableRetiredRestarts | 664 | 938, 954, 1268 | Core state and uploads | Core state and uploads; Startup and recovery | multiple writer groups |
| eventSpoolOrder | — | 6548 | Transcripts and spool | Transcripts and spool |  |
| eventSpoolTime | — | 6549 | Transcripts and spool | Transcripts and spool |  |
| handoffSettleMs | 628 | — | Message and submit | Core state and uploads |  |
| hookLocks | 640 | 1584, 1588, 1592 | Startup and recovery; Readiness and activity | Core state and uploads; Startup and recovery | multiple writer groups; coordination: inspect |
| idleSince | 640 | 3706, 3713, 3715, 3716, 3726, 3728, 4419, 4941, 5359, 5646, 5695, 7008, 7353, 7397 | Readiness and activity | Core state and uploads; Readiness and activity; Message and submit; Hooks and verifier reports | multiple writer groups |
| idleTurnGraceMs | 638 | — | Readiness and activity | Core state and uploads |  |
| installWaitLimitMs | 590 | — | Core state and uploads | Core state and uploads |  |
| internalAgentPolling | — | 3494, 3522 | Readiness and activity | Readiness and activity |  |
| internalAgentWatchers | 653 | 3498, 3509, 9362 | Readiness and activity; Listen | Core state and uploads; Readiness and activity; Listen | multiple writer groups; coordination: inspect |
| kimiTimer | — | 1342 | Startup and recovery; Listen | Startup and recovery | coordination: inspect |
| leadTerminal | 707 | — | Startup and recovery; Readiness and activity; Message and submit; Hooks and verifier reports; Update and HTTP | Core state and uploads |  |
| legacySpoolRecovery | — | 6640, 6647 | Transcripts and spool | Transcripts and spool |  |
| legacySubmitClaims | — | 3390, 4630, 4940, 5254, 5356 | Message and submit | Readiness and activity; Message and submit | multiple writer groups |
| logins | 669 | 7722, 7743 | Git, status and handoff | Core state and uploads; Git, status and handoff | multiple writer groups |
| managedTurnKey | 644 | 1600, 1606, 1611 | Startup and recovery | Core state and uploads; Startup and recovery | multiple writer groups |
| managedTurnKeyPromise | 645 | 1598, 1617 | Startup and recovery | Core state and uploads; Startup and recovery | multiple writer groups |
| messageStart | — | 4328 | Message and submit | Message and submit |  |
| messageStartInstances | — | 4291, 4292, 4293 | Message and submit | Message and submit |  |
| messageStartLocks | — | 4444, 4447, 4448 | Message and submit | Message and submit | coordination: inspect |
| messageStartSampledAt | — | 4488 | Message and submit | Message and submit |  |
| nativeOwners | 619 | — | Core state and uploads; Startup and recovery; Tmux and worktrees; Launch preparation; Launch and switch; Stop and archive; Git, status and handoff; Update and HTTP | Core state and uploads |  |
| nativeStartupOptions | 621 | — | — | Core state and uploads |  |
| nativeTimer | — | 1325 | Startup and recovery; Listen | Startup and recovery | coordination: inspect |
| options | 689 | 1231 | Core state and uploads; Startup and recovery; Launch and switch; Message and submit; Update and HTTP | Core state and uploads; Startup and recovery | multiple writer groups |
| pasteLandTimeoutMs | 629 | — | Readiness and activity; Message and submit | Core state and uploads |  |
| pastePollMs | 631 | — | Readiness and activity; Message and submit | Core state and uploads |  |
| pasteSettleMs | 626 | — | Readiness and activity; Message and submit | Core state and uploads |  |
| pasteStableMs | 630 | — | Message and submit | Core state and uploads |  |
| pendingCardRelays | 679 | 8990, 9120 | Core state and uploads | Core state and uploads; Update and HTTP | multiple writer groups; coordination: inspect |
| pendingConsultations | — | — | Readiness and activity | — | coordination: inspect |
| pendingPasteMeta | 641 | 4590, 4626, 4943, 5144, 5180, 5206, 5421, 5435, 5459 | Readiness and activity; Message and submit | Core state and uploads; Message and submit | multiple writer groups; coordination: inspect |
| pendingPastes | 641 | 4589, 4625, 4942, 5141, 5176, 5183, 5195, 5205, 5420, 5427, 5434, 5442, 5456, 5458 | Core state and uploads; Readiness and activity; Message and submit | Core state and uploads; Message and submit | multiple writer groups; coordination: inspect |
| pendingPasteStuckGraceMs | 632 | — | Readiness and activity | Core state and uploads | coordination: inspect |
| piStartupRetries | — | 4073, 4078, 4084, 4086, 4087 | Readiness and activity | Readiness and activity |  |
| platform | 650 | — | Update and HTTP | Core state and uploads |  |
| pollTimer | — | 1315 | Startup and recovery; Listen | Startup and recovery | coordination: inspect |
| preparingSubmitEnter | — | 5036, 5037, 5063 | Message and submit | Message and submit |  |
| previewTimeoutMs | 674 | — | Git, status and handoff | Core state and uploads |  |
| privateSecretSocket | 651 | — | Update and HTTP | Core state and uploads |  |
| projectTools | 613 | — | Update and HTTP | Core state and uploads |  |
| projectToolsBoot | 647 | 2107 | Launch preparation | Core state and uploads; Launch preparation | multiple writer groups |
| projectToolsLocks | 614 | 8542, 8545 | Update and HTTP | Core state and uploads; Update and HTTP | multiple writer groups; coordination: inspect |
| projectToolsState | 648 | 2107, 2114 | Launch preparation | Core state and uploads; Launch preparation | multiple writer groups |
| projectToolsWrites | 649 | 2107, 2147 | Launch preparation | Core state and uploads; Launch preparation | multiple writer groups |
| protectedReadiness | — | 3623, 3624, 3650 | Launch and switch; Message and submit | Readiness and activity |  |
| readinessPending | — | 3697, 3702 | Readiness and activity | Readiness and activity | coordination: inspect |
| readyChecks | 641 | 3571, 3573, 3687 | Readiness and activity | Core state and uploads; Readiness and activity | multiple writer groups |
| recoveringCompactions | — | 1298, 1306 | Hooks and verifier reports | Startup and recovery |  |
| repoQueues | 668 | 2063, 2064 | Tmux and worktrees | Core state and uploads; Tmux and worktrees | multiple writer groups; coordination: inspect |
| retiredPersistInFlight | 666 | 956, 958 | Core state and uploads | Core state and uploads | coordination: inspect |
| retiredRestarts | 660 | 1267, 1797, 2401, 2465, 2499, 6127 | Core state and uploads; Tmux and worktrees; Launch preparation; Stop and archive | Core state and uploads; Startup and recovery; Tmux and worktrees; Launch preparation; Stop and archive | multiple writer groups |
| retiredRestartsPath | 659 | — | Core state and uploads; Startup and recovery | Core state and uploads |  |
| retiredRestartWrites | 665 | 941 | Core state and uploads | Core state and uploads |  |
| retryDelay | 672 | — | Git, status and handoff | Core state and uploads |  |
| retryWindow | 671 | — | Git, status and handoff; Update and HTTP | Core state and uploads |  |
| root | 591 | — | Core state and uploads; Update and HTTP | Core state and uploads |  |
| screens | 696 | — | Startup and recovery; Stop and archive; Update and HTTP; Listen | Core state and uploads |  |
| screenTimer | — | 1294 | Startup and recovery; Listen | Startup and recovery | coordination: inspect |
| sensitivityWriting | — | 8474, 8478 | Update and HTTP | Update and HTTP |  |
| server | 670 | 9330 | Listen | Core state and uploads; Listen | multiple writer groups |
| sessions | 625 | 1242, 1567, 1570, 2859, 2911 | Core state and uploads; Startup and recovery; Tmux and worktrees; Launch preparation; Launch and switch; Readiness and activity; Message and submit; Stop and archive; Transcripts and spool; Git, status and handoff; Update and HTTP | Core state and uploads; Startup and recovery; Launch and switch | multiple writer groups |
| sessionsPath | 618 | — | Startup and recovery | Core state and uploads |  |
| sessionWrite | — | 1628, 1632 | Startup and recovery | Startup and recovery |  |
| sessionWrites | 643 | — | — | Core state and uploads |  |
| settleStartTimeoutMs | — | — | Stop and archive | — |  |
| settleStopTimeoutMs | — | — | Stop and archive | — |  |
| sharedKeysLock | 616 | 8552 | Update and HTTP | Core state and uploads; Update and HTTP | multiple writer groups; coordination: inspect |
| sharedKeysPage | 615 | — | Update and HTTP | Core state and uploads |  |
| signInGeneration | 623 | — | Launch preparation; Git, status and handoff; Update and HTTP | Core state and uploads |  |
| spoolCursor | — | 6659, 6662 | Transcripts and spool | Transcripts and spool |  |
| spoolInterval | 673 | — | Listen | Core state and uploads | coordination: inspect |
| spoolPasses | — | 6588, 6589 | Transcripts and spool | Transcripts and spool |  |
| spoolTimer | — | 9343 | Listen | Listen | coordination: inspect |
| startingBranches | 667 | 1863, 1981, 1995, 2773, 2776 | Tmux and worktrees | Core state and uploads; Tmux and worktrees; Launch and switch | multiple writer groups |
| startingMeta | 657 | 2641, 2657 | Core state and uploads; Tmux and worktrees; Launch preparation; Launch and switch; Stop and archive; Update and HTTP | Core state and uploads; Launch and switch | multiple writer groups |
| startingNames | 656 | 2649, 2657 | Startup and recovery; Tmux and worktrees; Launch preparation; Launch and switch; Readiness and activity; Stop and archive; Git, status and handoff | Core state and uploads; Launch and switch | multiple writer groups |
| startingToolPins | — | 2813, 2814, 2934 | — | Launch and switch |  |
| startingUp | — | 1225, 9332 | Transcripts and spool | Startup and recovery; Listen | multiple writer groups |
| startingWorktrees | 655 | 1741, 2775 | Tmux and worktrees | Core state and uploads; Tmux and worktrees; Launch and switch | multiple writer groups |
| stateDir | 593 | — | Core state and uploads; Startup and recovery; Tmux and worktrees; Launch preparation; Launch and switch; Readiness and activity; Message and submit; Stop and archive; Transcripts and spool; Hooks and verifier reports; Git, status and handoff; Update and HTTP | Core state and uploads |  |
| statusPoll | — | 7814, 7816 | Git, status and handoff | Git, status and handoff |  |
| stepReads | 652 | 3565, 3566 | Readiness and activity | Core state and uploads; Readiness and activity | multiple writer groups |
| stepsTimer | — | 1317 | Startup and recovery; Listen | Startup and recovery | coordination: inspect |
| structuredHookTimer | — | 9345 | Listen | Listen | coordination: inspect |
| structuredOffsets | 680 | — | — | Core state and uploads |  |
| submitMaxRetries | 635 | — | Readiness and activity; Message and submit | Core state and uploads |  |
| submitQueues | 640 | 1577, 1580, 1581 | Startup and recovery; Readiness and activity | Core state and uploads; Startup and recovery | multiple writer groups; coordination: inspect |
| submitting | 640 | 4631, 4939, 5255, 5357 | Core state and uploads; Launch and switch; Readiness and activity | Core state and uploads; Message and submit | multiple writer groups |
| submitVerifyPollMs | 634 | — | Readiness and activity; Message and submit | Core state and uploads |  |
| submitVerifyTimeoutMs | 633 | — | Readiness and activity; Message and submit | Core state and uploads |  |
| successionAttempts | 662 | 858, 859, 1261 | Core state and uploads; Launch and switch; Readiness and activity | Core state and uploads; Startup and recovery | multiple writer groups |
| successionPath | 661 | — | Core state and uploads; Startup and recovery | Core state and uploads |  |
| successionWrites | 663 | 811 | Core state and uploads | Core state and uploads |  |
| sudo | 692 | — | Startup and recovery; Transcripts and spool; Update and HTTP; Listen | Core state and uploads |  |
| sudoTimer | — | 9350 | Listen | Listen | coordination: inspect |
| switchRequests | — | 3012, 3015, 3019 | Launch and switch | Launch and switch |  |
| syncCardTimeoutMs | 637 | — | Update and HTTP | Core state and uploads |  |
| threadGitOperations | 682 | 7544, 7549, 7550 | Git, status and handoff | Core state and uploads; Git, status and handoff | multiple writer groups |
| threadLocks | 681 | 791, 795, 799 | Core state and uploads | Core state and uploads | coordination: inspect |
| tmpCleanup | 603 | — | Core state and uploads; Startup and recovery; Launch and switch | Core state and uploads |  |
| tmpCleanupTimer | — | 1288 | Startup and recovery; Listen | Startup and recovery | coordination: inspect |
| tmpSweeping | — | 1391, 1433 | Startup and recovery | Startup and recovery |  |
| tmpSweepMs | 611 | — | Startup and recovery | Core state and uploads |  |
| toolRuns | 646 | 9180, 9212 | Readiness and activity; Update and HTTP | Core state and uploads; Update and HTTP | multiple writer groups |
| traceLogger | 698 | — | Hooks and verifier reports | Core state and uploads |  |
| transcriptProofs | — | 6443, 6459, 6465, 6482, 6488, 6489, 6490, 6496, 6511 | Transcripts and spool | Transcripts and spool |  |
| trustMoveRetryMs | — | — | Readiness and activity | — |  |
| trustMoves | — | 3600, 3602 | Readiness and activity | Readiness and activity |  |
| trustTimer | — | 1346 | Startup and recovery; Listen | Startup and recovery | coordination: inspect |
| tryService | 612 | — | Update and HTTP | Core state and uploads |  |
| typing | 699 | — | Readiness and activity; Message and submit; Stop and archive; Update and HTTP | Core state and uploads |  |
| unityPrep | — | 780 | Core state and uploads | Core state and uploads |  |
| updateOpInFlight | 592 | 8429, 8437 | Update and HTTP | Core state and uploads; Update and HTTP | multiple writer groups; coordination: inspect |
| uploadRequests | 688 | 985, 1013 | Core state and uploads; Stop and archive | Core state and uploads |  |
| uvxPreps | — | 785, 786 | Core state and uploads | Core state and uploads |  |
| verifierReplacementLedger | — | 2317 | — | Launch preparation |  |
| verifierReports | 691 | — | Transcripts and spool; Hooks and verifier reports; Update and HTTP; Listen | Core state and uploads |  |
| version | 677 | — | Launch and switch; Git, status and handoff; Update and HTTP | Core state and uploads |  |
| win | 697 | — | Core state and uploads; Startup and recovery; Tmux and worktrees; Launch and switch; Readiness and activity; Stop and archive; Git, status and handoff; Update and HTTP; Listen | Core state and uploads |  |
| windowsStatusTimeoutMs | — | — | Update and HTTP | — |  |
| winTimer | — | 1292 | Startup and recovery; Listen | Startup and recovery | coordination: inspect |
| writers | 693 | — | Startup and recovery; Stop and archive; Git, status and handoff | Core state and uploads |  |

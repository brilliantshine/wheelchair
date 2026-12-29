# Machine service cross-group dependencies

Checked against `6f25a05755ea52d8dfaad79ad7d024495d552aef`; source `machine/service.js`. Groups match the responsibility inventory. Parsed direct `this.method()` calls only; callbacks, computed calls and external modules may add edges. Method names in each cell are targets. Cycles below are strongly connected components, not an enumeration of every path.

| Caller → callee group | Target methods |
|---|---|
| Core state and uploads → Git, status and handoff | checkVersion, cliStatus, projects |
| Core state and uploads → Launch and switch | assertProtectedIdle |
| Core state and uploads → Launch preparation | admitSplit |
| Core state and uploads → Readiness and activity | archiveFenced, asideScope, emitEvent |
| Core state and uploads → Startup and recovery | isAgentLive, log, persistSessions, secret, withHookLock, withSessionLock |
| Core state and uploads → Stop and archive | enterCleanup, restartSession |
| Core state and uploads → Tmux and worktrees | pane, tmux |
| Core state and uploads → Transcripts and spool | drainSpool |
| Git, status and handoff → Core state and uploads | persistArchiveMarkers, withThreadLock |
| Git, status and handoff → Readiness and activity | archiveFenced |
| Git, status and handoff → Startup and recovery | comparisonSourceHeld, liveTmux, log, persistSessions, secret, sweepTmp |
| Git, status and handoff → Stop and archive | stop |
| Git, status and handoff → Tmux and worktrees | baseProblem, inRepoQueue, tmux |
| Git, status and handoff → Transcripts and spool | drainSpool, spool |
| Hooks and verifier reports → Core state and uploads | archiveInputClosed |
| Hooks and verifier reports → Launch and switch | manifestFor |
| Hooks and verifier reports → Message and submit | settleFollowUpdatesOnTurnEnd |
| Hooks and verifier reports → Readiness and activity | clearCompactionInput, emitEvent, readSteps, stopCompactionWatcher, watchCompaction |
| Hooks and verifier reports → Startup and recovery | liveTmux, log, persistSessions, withHookLock, withSessionLock |
| Hooks and verifier reports → Tmux and worktrees | managed, pane, tmux |
| Hooks and verifier reports → Transcripts and spool | copyTranscript, drainSpool, rejectSpool, spool |
| Launch and switch → Core state and uploads | assertSuccessionInput, isRetiredStart, withThreadLock |
| Launch and switch → Git, status and handoff | versionGate |
| Launch and switch → Launch preparation | admitSplit, checkPlannedVerifier, checkReplacementWorker, commandFor, comparisonInput, comparisonLaunchState, comparisonPaneMatches, confirmComparisonLaunch, replacementWorker, transferWorkerWorktree, validateCaptureGrant, verifierLaunchIdentity, verifierReplacement |
| Launch and switch → Message and submit | retainLegacySubmitsOnStop |
| Launch and switch → Readiness and activity | abortToolRuns, archiveFenced, checkReady, clearSubmitState, emitEvent, readyText, removeMcpConfig, stopFatal |
| Launch and switch → Startup and recovery | liveTmux, log, persistSessions, sweepAgyTools, withHookLock, withSessionLock |
| Launch and switch → Tmux and worktrees | checkoutKey, createMultiWorktree, createWorktree, inRepoQueue, managed, pane, projectLead, refuseSharedWorktree, removePlanningCheckout, rollbackMulti, sessionName, tmux |
| Launch and switch → Transcripts and spool | copyTranscript |
| Launch preparation → Core state and uploads | ensureRetiredPersisted, retireKey, withThreadLock |
| Launch preparation → Git, status and handoff | observeSplitStatus |
| Launch preparation → Startup and recovery | liveTmux, log, persistSessions, withSessionLock |
| Launch preparation → Stop and archive | enterCleanup, recoveryStopConfirmed |
| Launch preparation → Tmux and worktrees | tmux |
| Listen → Message and submit | pollStructuredHooks |
| Listen → Readiness and activity | stopCompactionWatcher |
| Listen → Startup and recovery | init, log |
| Listen → Transcripts and spool | drainSpool |
| Listen → Update and HTTP | handle |
| Message and submit → Core state and uploads | archiveInputClosed, assertSuccessionInput, assertSuccessionOpen |
| Message and submit → Readiness and activity | dismissSafeOverlay, retryPiStartupEnter |
| Message and submit → Startup and recovery | liveTmux, log, persistSessions, withHookLock, withSessionLock |
| Message and submit → Tmux and worktrees | managed, pane, tmux |
| Message and submit → Transcripts and spool | spool |
| Readiness and activity → Core state and uploads | archiveInputClosed, assertSuccessionInput, isRetiredStart |
| Readiness and activity → Git, status and handoff | checkStartupExit |
| Readiness and activity → Hooks and verifier reports | hook |
| Readiness and activity → Launch and switch | failedResume |
| Readiness and activity → Launch preparation | confirmComparisonLaunch, hasManagedLaunch |
| Readiness and activity → Message and submit | hasMessageStart, messageStartController, retainLegacySubmitsOnStop, sampleMessageStarts, submit |
| Readiness and activity → Startup and recovery | liveTmux, log, persistSessions, retireVerifierCheckout, withHookLock, withSessionLock |
| Readiness and activity → Stop and archive | finalizeConfirmedStop |
| Readiness and activity → Tmux and worktrees | managed, pane, removePlanningCheckout, tmux |
| Readiness and activity → Transcripts and spool | deliveryId, drainSpool, rejectSpool, spool |
| Startup and recovery → Core state and uploads | retireKey, withThreadLock |
| Startup and recovery → Git, status and handoff | checkVersion |
| Startup and recovery → Launch and switch | recoverProtectedSwitches |
| Startup and recovery → Launch preparation | comparisonLaunchState, confirmComparisonLaunch, hasManagedLaunch |
| Startup and recovery → Message and submit | indexMessageStart, messageStartController |
| Startup and recovery → Readiness and activity | archiveFenced, periodic, pollInternalAgents, pollReadiness, pollSteps, pollTrust, pollTurns, prepareOfflineHooks, reconcileLostLeadPanes, reconcileLostWorkers, recoverCompactions, stopFatal |
| Startup and recovery → Tmux and worktrees | removePlanningCheckout, sweepPlanningCheckouts, tmux |
| Startup and recovery → Transcripts and spool | sweepCopyHashes |
| Stop and archive → Core state and uploads | ensureRetiredPersisted, isDurablyRetired, isRetiredStart, persistArchiveMarkers, retireKey, withThreadLock |
| Stop and archive → Launch preparation | comparisonLaunchState, comparisonPaneMatches, confirmComparisonLaunch |
| Stop and archive → Message and submit | getSubmissionStatus, hasMessageStart, messageStartController, retainLegacySubmitsOnStop |
| Stop and archive → Readiness and activity | abortToolRuns, archiveFenced, clearSubmitState, confirmLegacyHelperStop, finishCompaction, prepareOfflineHooksForSession, removeMcpConfig, stopFatal |
| Stop and archive → Startup and recovery | liveTmux, log, persistSessions, retireVerifierCheckout, sweepAgyTools, withHookLock, withSessionLock |
| Stop and archive → Tmux and worktrees | cancelPlanning, managed, removePlanningCheckout, tmux |
| Tmux and worktrees → Core state and uploads | ensureRetiredPersisted, isRetiredStart, retireKey |
| Tmux and worktrees → Git, status and handoff | fetchHandoffBranch |
| Tmux and worktrees → Launch preparation | hasManagedLaunch |
| Tmux and worktrees → Readiness and activity | archiveFenced |
| Tmux and worktrees → Startup and recovery | liveTmux, log |
| Tmux and worktrees → Stop and archive | stop |
| Transcripts and spool → Hooks and verifier reports | hook |
| Transcripts and spool → Readiness and activity | bindTranscript, settleUntrackedPromptClear |
| Transcripts and spool → Startup and recovery | log, persistSessions, secret, withHookLock, withSessionLock |
| Transcripts and spool → Tmux and worktrees | managed |
| Update and HTTP → Core state and uploads | archiveInputClosed, copyFile, copyImage, getUnityPrep, getUvxPrep, handoffUploads, readAttachment, requireCompletedHandoff, resolveUploads, succession, upload, waitForHarnessInstall |
| Update and HTTP → Git, status and handoff | forwardSession, git, handoff, launchDiagnostic, loginPane, loginRecord, loginState, observeSplitStatus, pollStatus, preview, projects, reconcilePiExits, sessionList, startLogin |
| Update and HTTP → Hooks and verifier reports | hook |
| Update and HTTP → Launch and switch | getSwitchStatus, start, switchSession |
| Update and HTTP → Launch preparation | comparisonPaneMatches, comparisonReceipt, modelCatalog, recordRecoveryRefusal, retireIfUnadmitted, tmuxPath |
| Update and HTTP → Message and submit | getSubmissionStatus, legacySubmitPane, managedRecover, managedSubmit, messageStartRoute, rawKeys, submit, submitFollowUpdate |
| Update and HTTP → Readiness and activity | archiveFenced, compact |
| Update and HTTP → Startup and recovery | authorize, isAgentLive, liveTmux, log, secret, withHookLock, withSessionLock |
| Update and HTTP → Stop and archive | archive, recoveryStopConfirmed, restartSession, settleStart, stop, stopFollowUpdate, stopForVerifierRecovery, withCleanupAdmission |
| Update and HTTP → Tmux and worktrees | cancelPlanning, inRepoQueue, managed, pane, projectLead, tmux |
| Update and HTTP → Transcripts and spool | drainSpool, pendingWorkerReports, rejectSpool, relayComparisonWorkerResult, spool, spoolActive, spoolOwner, transcript |

## Cycles

- Core state and uploads ↔ Startup and recovery ↔ Tmux and worktrees ↔ Launch preparation ↔ Launch and switch ↔ Readiness and activity ↔ Message and submit ↔ Stop and archive ↔ Transcripts and spool ↔ Hooks and verifier reports ↔ Git, status and handoff

## Module-level lexical names used

These are resolved names declared at module scope and referenced from each source area, including requires, constants and helpers; member names and runtime globals are not included.

| Group | Names |
|---|---|
| Launch and switch | CODEX_MODES, COMPARISON_SCOPE_ENTERED, COMPARISON_TMUX_INSTANCE, EFFORTS, accountDir, adapters, atomicWrite, commandAsync, composeRolePrompt, connectors, crypto, defaultAccount, die, fsp, invalidateManagedTurn, isDeepStrictEqual, isSafeEffort, json, leadInput, listWords, mkdir, paneSnapshot, path, planning, publicSession, refusal, safeName, shellQuote, startOptions, threadName, toolPreparation, verifierGatePath |
| Update and HTTP | HUB_HEADER, IMAGE_TYPES, ROOT, accountDir, adapters, atomicWrite, bodyOf, branches, command, commandAsync, connectors, crypto, defaultAccount, die, folderTools, fs, fsp, getTerminalPublicMetadata, gitIdentityArgs, harnessInstall, hasWindowsProgram, installExitHandlers, isSessionEnrolled, json, leadInput, limitedUntil, loadRecipes, machineKeyedTools, multiRepo, nowIso, os, path, planFiles, planning, prepareWorkerResult, privateSecret, projectIdentity, projectSetup, providers, readJson, readKeyStore, readProjectMcp, readSharedKeys, refusal, requestJson, runScript, screenTools, send, spawn, stripAnsi, submitBinding, threadName, toolEnv, updateGit, usableReason, windowsTarget |
| Tmux and worktrees | branches, command, commandAsync, connectors, die, fs, fsp, idOnly, identity, linkInstalledPackages, matches, multiRepo, path, planning, projectLead, safeName, scrubOutput, sentBase, threadName |
| Launch preparation | COMPARISON_ROLES, COMPARISON_TMUX_INSTANCE, adapters, commandAsync, connectors, createVerifierReplacement, crypto, defaultAccount, die, fs, fsp, isDeepStrictEqual, json, listWords, mkdir, multiRepo, path, planning, publicSession, readVerifierGate, safeName, threadName, toolPreparation, verifierGatePath, verifierReportBinding |
| Git, status and handoff | HUB_HEADER, accountDir, adapters, asyncStatus, buildProgress, command, commandAsync, connectors, defaultAccount, die, fs, fsp, gitIdentityArgs, homePath, idOnly, installSource, isDeepStrictEqual, loadRecipes, matches, normalizeGithubOrigin, os, path, planning, prBaseArgs, projectSetup, providers, publicSession, requestJson, scrubOutput, shellQuote, spawn |
| Startup and recovery | HUB_HEADER, TOKEN_HEADER, adapters, atomicWrite, command, connectors, crypto, defaultAccount, fs, fsp, json, leadInput, maybeTailscaleIp, mkdir, path, planning, readJson, safeName |
| Readiness and activity | adapters, atomicWrite, closeDiscovery, connectors, crypto, defaultAccount, fsp, invalidateManagedTurn, isSessionEnrolled, json, leadInput, nowIso, path, planning, pollInternalAgentSource, readJson, sameSubmitBinding, submitBinding |
| Stop and archive | adapters, command, defaultAccount, die, fs, fsp, gitIdentityArgs, isDeepStrictEqual, isSessionEnrolled, leadInput, mkdir, path, planning, publicSession, safeName, storedName, threadName |
| Core state and uploads | ActivityTracker, ArchiveConfirmed, AsideTurns, CommandRequests, DEFAULT_STATE, HUB_HEADER, IMAGE_TYPES, INSTALL_POLL_MS, INSTALL_WAIT_LIMIT_MS, PREVIEW_TIMEOUT_MS, ROOT, ScreenManager, SignInGeneration, SudoRequests, TryService, UPLOAD_LIMIT, VerifierReportLookup, WinBridge, WriterLedger, accountDir, adapters, atomicWrite, command, commandAsync, connectors, createAsyncTraceLogger, createLeadTerminalController, createProjectTools, createScanner, createTerminalTyping, createTmpCleanup, crypto, die, fs, fsp, harnessInstall, json, leadInput, mkdir, openUploadSource, os, parsePositiveMs, path, pipeline, readCaptures, readJson, requestJson, safeName, scrubOutput, storedName, threadName, uploadName |
| Message and submit | adapters, atomicWrite, consumedStructuredSubmission, createMessageStart, crypto, defaultAccount, die, fsp, hasActiveManagedState, invalidateManagedTurn, isProtectedSubmit, isSessionEnrolled, json, leadInput, legacyAttempt, legacySubmission, legacyTransferResult, limitedUntil, managedRecover, managedSubmit, messageStartNow, ownPaste, path, pollStructuredHooks, prepareStructuredCompletion, readJson, recordSessionSubmit, sameSubmitBinding, scrubOutput, submitBinding, submitEvidence, textDigest, writeReportFile |
| Transcripts and spool | COPY_HASHES_IDLE_MS, HUB_HEADER, MAX_TRANSCRIPT_ENDS, MAX_TRANSCRIPT_PROOFS, acknowledgeStructuredCompletion, adapters, atomicWrite, bindWorkerResult, crypto, fsp, json, leadInput, mkdir, nowIso, path, readJson, requestJson, safeName, workerRelay, writeReportFile |
| Hooks and verifier reports | adapters, connectors, correlateGenuineHook, crypto, defaultAccount, fsp, hasActiveManagedState, invalidateManagedTurn, isSafeEffort, isSessionEnrolled, isTimingConsistent, isTurnSuppressed, json, leadInput, limitedUntil, path, readJson, sameLaunch, sanitizeHookTiming, sanitizeIsoTimestamp, syncReportDirectory, verifierReportBinding, writeReportFile |
| Listen | DEFAULT_STATE, MachineService, closeDiscovery, command, commandAsync, http, normalizeGithubOrigin, parseArgs |

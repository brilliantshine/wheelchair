// Used once for this split; machine/AGENTS.md says where things live now.
'use strict';
module.exports = {
  "methods": {
    "state.js": [
      "withThreadLock",
      "withSessionLock",
      "withHookLock",
      "getManagedTurnKey",
      "persistSessions",
      "persistArchiveMarkers",
      "persistSuccession",
      "persistRetiredRestarts",
      "retireKey",
      "isRetiredStart",
      "isDurablyRetired",
      "ensureRetiredPersisted",
      "log",
      "secret",
      "authorize",
      "periodic",
      "adapterFor",
      "launchDiagnostic"
    ],
    "tmux.js": [
      "tmux",
      "tmuxPath",
      "managed",
      "pane",
      "sessionName",
      "liveTmux",
      "isAgentLive",
      "liveNativeNames",
      "heldNativeNames",
      "rawLocked",
      "raw",
      "rawKeys"
    ],
    "startup.js": [
      "init",
      "recoverFromTmux",
      "reconcileLostWorkers",
      "reconcileLostLeadPanes",
      "prepareOfflineHooksForSession",
      "prepareOfflineHooks"
    ],
    "cleanup.js": [
      "sweepTmp",
      "comparisonSourceHeld",
      "removeVerifierCheckout",
      "retryWindowsRetirement",
      "retireVerifierCheckout",
      "sweepAgyTools",
      "removeMcpConfig",
      "comparisonCleanup",
      "deferComparisonWorkerCleanup",
      "removeWorkerWorktree"
    ],
    "uploads.js": [
      "reserveUpload",
      "upload",
      "validateUploadSelection",
      "requireCompletedHandoff",
      "openStoredUpload",
      "resolveUploads",
      "handoffUploads",
      "uploadCaptureSources",
      "uploadCredentialPaths",
      "openCardSource",
      "openAttachmentSource",
      "authorizeSpecialAttachment",
      "readAttachment",
      "copyCardSource",
      "copyImage",
      "copyFile"
    ],
    "succession.js": [
      "archiveInputClosed",
      "assertSuccessionOpen",
      "assertSuccessionInput",
      "succession",
      "applySuccession"
    ],
    "worktrees.js": [
      "checkoutKey",
      "refuseSharedWorktree",
      "projectLead",
      "createPlanningWorktree",
      "removePlanningCheckout",
      "sweepPlanningCheckouts",
      "createWorktree",
      "createMultiWorktree",
      "rollbackMulti",
      "baseProblem",
      "requireBase",
      "inRepoQueue",
      "startDefault",
      "checkoutDefault",
      "defaultBranch",
      "threadWorktree",
      "transferWorkerWorktree"
    ],
    "tool-prep-runs.js": [
      "waitForHarnessInstall",
      "getUnityPrep",
      "getUvxPrep",
      "toolPreparationCommand",
      "validProjectToolsState",
      "updateProjectTools",
      "abortToolRuns"
    ],
    "comparison-launch.js": [
      "comparisonInput",
      "checkPlannedVerifier",
      "validateCaptureGrant",
      "comparisonPaneMatches",
      "hasManagedLaunch",
      "replacementWorker",
      "checkReplacementWorker",
      "confirmComparisonLaunch",
      "confirmNativeLaunch",
      "verifierLaunchIdentity",
      "verifierReplacement",
      "comparisonLaunchState",
      "comparisonReceipt",
      "recoveryLaunchReceipt",
      "recordRecoveryRefusal"
    ],
    "start.js": [
      "start",
      "requireStoppedNativeLeads",
      "startNamed",
      "retireIfUnadmitted",
      "finishUnadmittedRetirement",
      "settleStart",
      "cancelPlanning"
    ],
    "launch.js": [
      "commandFor",
      "launchEnv",
      "manifestFor",
      "startIn",
      "prepareLaunch"
    ],
    "switch.js": [
      "assertProtectedIdle",
      "switchSession",
      "acceptSwitch",
      "getSwitchStatus",
      "recoverProtectedSwitches",
      "runSwitch",
      "failedResume"
    ],
    "accounts.js": [
      "checkFreshProviderRunForTerminal",
      "modelCatalog",
      "admitSplit",
      "observeSplitStatus",
      "loginRecord",
      "startLogin",
      "loginPane",
      "loginState"
    ],
    "status.js": [
      "sessionList",
      "pollStatus",
      "readStatus",
      "statusInventory",
      "status",
      "launchPath",
      "checkVersion",
      "versionGate",
      "managedStatus",
      "cliStatus",
      "preview",
      "projects"
    ],
    "readiness.js": [
      "readyText",
      "dismissSafeOverlay",
      "fatalKimi",
      "stopFatal",
      "checkStartupExit",
      "reconcilePiExits",
      "checkReady",
      "pollReadiness",
      "pollTerminalReadiness",
      "pollTrust",
      "settleUntrackedPromptClear",
      "checkPrompt",
      "retryPiStartupEnter"
    ],
    "turn-activity.js": [
      "asideScope",
      "bindTranscript",
      "pollTurns",
      "pollSteps",
      "pollInternalAgents",
      "readSteps",
      "readActivitySample",
      "sampleActivity",
      "finishActivitySample",
      "buildImplicitSourceEvidence",
      "reconcileEnrolledInterrupt"
    ],
    "compaction.js": [
      "clearCompactionInput",
      "stopCompactionWatcher",
      "finishCompaction",
      "recoverCompactions",
      "watchCompaction",
      "compact"
    ],
    "message-start-records.js": [
      "messageStartFile",
      "messageStartRecord",
      "indexMessageStart",
      "hasMessageStart",
      "isWatchedSubmitId",
      "messageStartController",
      "messageStartKnown",
      "withMessageStartLock",
      "messageStartRoute",
      "messageStartRouteLocked",
      "sampleMessageStarts"
    ],
    "submit.js": [
      "submit",
      "managedSubmit",
      "managedRecover",
      "prepareStructuredCompletion",
      "pollStructuredHooks",
      "runSubmit"
    ],
    "submit-records.js": [
      "legacySubmitPane",
      "assertLegacyComposer",
      "clearSubmitState",
      "confirmLegacyHelperStop",
      "dropLegacyAttempt",
      "retainedLegacySubmit",
      "retainLegacySubmitsOnStop",
      "transferLegacyForTypingLocked",
      "pruneHistoricalProtectedSubmits",
      "getSubmissionStatus"
    ],
    "follow-updates.js": [
      "retainedFollowUpdate",
      "updateRetainedFollowUpdate",
      "followUpdateResponse",
      "checkFollowUpdateEvidence",
      "settleFollowUpdatesOnTurnEnd",
      "submitFollowUpdate",
      "stopFollowUpdate",
      "assertFollowUpdateStopTarget",
      "admitFollowUpdateStop"
    ],
    "stop.js": [
      "enterCleanup",
      "withCleanupAdmission",
      "recoveryStopConfirmed",
      "stopForVerifierRecovery",
      "stop",
      "finalizeConfirmedStop",
      "restartSession",
      "finishRestartCleanup"
    ],
    "archive.js": [
      "archiveFenced",
      "archiveCommit",
      "teardownWorktrees",
      "archive",
      "archiveScope",
      "archiveLegacy"
    ],
    "transcripts.js": [
      "copyTranscript",
      "sweepCopyHashes",
      "copyTranscriptNow",
      "transcriptRevision",
      "transcriptProof",
      "readTranscript",
      "transcript"
    ],
    "spool.js": [
      "emitEvent",
      "hasSpooledEvent",
      "spoolWaiting",
      "spool",
      "orderTime",
      "deliveryId",
      "rejectSpool",
      "spoolOwner",
      "spoolActive",
      "drainSpool",
      "pendingWorkerReports",
      "spoolHeads",
      "runSpoolPass",
      "retryComparisonWorkerResults",
      "relayComparisonWorkerResult",
      "drainSpoolNow",
      "forwardSession"
    ],
    "verifier-stops.js": [
      "verifierReportCandidate",
      "verifierReportRawStops",
      "stageRawEvent",
      "admitVerifierReportStop",
      "settlePausedVerifierStop"
    ],
    "hooks.js": [
      "hook"
    ],
    "git.js": [
      "gitPath",
      "mergeInProgress",
      "rebaseInProgress",
      "gitBusy",
      "git",
      "gitOperation",
      "publishCommittedProgress"
    ],
    "handoff.js": [
      "pushesDrained",
      "fetchHandoffBranch",
      "handoff",
      "handoffAction"
    ],
    "update.js": [
      "updateFile",
      "updateState",
      "updateServing",
      "updateCanonical",
      "updateCheck",
      "updateApply"
    ],
    "service.js": [
      "constructor",
      "listen",
      "handle"
    ]
  },
  "plain": {
    "constants.js": [
      "ROOT",
      "DEFAULT_STATE",
      "HUB_HEADER",
      "TOKEN_HEADER",
      "UPLOAD_LIMIT",
      "IMAGE_TYPES",
      "COMPARISON_ROLES",
      "COMPARISON_TMUX_INSTANCE",
      "COMPARISON_SCOPE_ENTERED",
      "PREVIEW_TIMEOUT_MS",
      "INSTALL_POLL_MS",
      "INSTALL_WAIT_LIMIT_MS"
    ],
    "values.js": [
      "die",
      "json",
      "listWords",
      "stripAnsi",
      "shellQuote",
      "threadName",
      "safeName",
      "validSlug",
      "storedName",
      "uploadName",
      "accountDir"
    ],
    "files.js": [
      "mkdir",
      "atomicWrite",
      "readJson"
    ],
    "http.js": [
      "bodyOf",
      "send",
      "requestJson"
    ],
    "run-command.js": [
      "command",
      "commandAsync",
      "gitIdentityArgs"
    ],
    "adapters.js": [
      "defaultAccount",
      "machineKeyedTools",
      "isSafeEffort",
      "adapters"
    ],
    "repositories.js": [
      "normalizeGithubOrigin",
      "sentBase",
      "prBaseArgs",
      "linkInstalledPackages"
    ],
    "plan-files.js": [
      "planFiles",
      "gitAsync",
      "PLAN_FILES",
      "ARCHIVED_ARTIFACT"
    ],
    "submissions.js": [
      "isProtectedSubmit",
      "consumedStructuredSubmission",
      "legacyAttempt",
      "legacySubmission",
      "legacyTransferResult",
      "submitBinding",
      "sameSubmitBinding",
      "textDigest",
      "submitEvidence",
      "recordSessionSubmit"
    ],
    "session-view.js": [
      "publicSession",
      "paneSnapshot"
    ],
    "start-options.js": [
      "composeRolePrompt",
      "startOptions",
      "PERMISSION_MODES",
      "CODEX_MODES",
      "EFFORTS",
      "ROLE_CARDS",
      "ROLE_REALISM",
      "ROLE_REPO_LAW"
    ],
    "startup.js": [
      "maybeTailscaleIp"
    ],
    "transcripts.js": [
      "COPY_HASHES_IDLE_MS",
      "MAX_TRANSCRIPT_PROOFS",
      "MAX_TRANSCRIPT_ENDS"
    ],
    "service.js": [
      "parseArgs"
    ]
  },
  "routes": [
    {
      "name": "routeMachine",
      "file": "routes-machine.js",
      "anchor": "if (request.method === 'POST' && url.pathname === '/v1/report-logs') {"
    },
    {
      "name": "routeProjectTools",
      "file": "routes-machine.js",
      "anchor": "if (request.method === 'POST' && url.pathname === '/v1/project-tools/unity-prep') {"
    },
    {
      "name": "routeAccounts",
      "file": "routes-machine.js",
      "anchor": "if (request.method === 'POST' && ['/v1/projects/validate-multi', '/v1/projects/scan-folder', '/v1/threads/changed-repos'].includes(url.pathname)) {"
    },
    {
      "name": "routeThreads",
      "file": "routes-threads.js",
      "anchor": "if (request.method === 'POST' && url.pathname === '/v1/project-lead/refresh') {"
    },
    {
      "name": "routeSession",
      "file": "routes-threads.js",
      "anchor": "if (pathBits[0] === 'v1' && pathBits[1] === 'sessions' && pathBits[2]) {"
    },
    {
      "name": "routeLeadInput",
      "file": "routes-threads.js",
      "anchor": "if (pathBits[0] === 'v1' && pathBits[1] === 'managed-turns' && pathBits[2] && pathBits.length === 4 && request.method === 'POST') {"
    },
    {
      "name": "routeHubServices",
      "file": "routes-machine.js",
      "anchor": "if (request.method === 'POST' && url.pathname === '/v1/commands/start') {"
    },
    {
      "name": "admitAgentRequest",
      "file": "routes.js",
      "anchor": "if (url.pathname.startsWith('/v1/agent/')) {"
    },
    {
      "name": "routeAgentFiles",
      "file": "routes-agent.js",
      "anchor": "if (request.method === 'POST' && url.pathname === '/v1/agent/attachment') {"
    },
    {
      "name": "routeAgentCards",
      "file": "routes-agent.js",
      "anchor": "if (request.method === 'POST' && url.pathname === '/v1/agent/cards') {"
    },
    {
      "name": "routeAgentTools",
      "file": "routes-agent.js",
      "anchor": "if (request.method === 'POST' && url.pathname === '/v1/agent/hooks') {"
    },
    {
      "name": "routeAgentRelays",
      "file": "routes-agent.js",
      "anchor": "if (request.method === 'POST' && ['/v1/agent/assistant', '/v1/agent/project-lead', '/v1/agent/package', '/v1/agent/board'].includes(url.pathname)) {"
    },
    {
      "name": "routeAgentSessions",
      "file": "routes-agent.js",
      "anchor": "if (request.method === 'POST' && ['/v1/agent/session', '/v1/agent/round'].includes(url.pathname)) {"
    }
  ],
  "replacements": [
    {
      "from": "path.resolve(__dirname, '..')",
      "to": "path.resolve(__dirname, '..', '..', '..')",
      "count": 1
    },
    {
      "from": "path.join(__dirname, 'lib',",
      "to": "path.join(ROOT, 'machine', 'lib',",
      "count": 2
    },
    {
      "from": "MachineService.prototype.emitEvent",
      "to": "SpoolMethods.prototype.emitEvent",
      "count": 2
    },
    {
      "from": "planningGitInput = await bodyOf(request)",
      "to": "context.planningGitInput = await bodyOf(request)",
      "count": 1
    },
    {
      "from": "planningGitInput?.operation",
      "to": "context.planningGitInput?.operation",
      "count": 1
    }
  ]
};

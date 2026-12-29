// Used once for this split; viewer/AGENTS.md says where things live now.
'use strict';
module.exports = {
  "session-lookup.js": {
    "trial": 10,
    "job": "Find an agent in a thread by name",
    "names": [
      "session"
    ]
  },
  "turns.js": {
    "trial": 117,
    "job": "Begin and end a turn, and record its steps and thinking",
    "names": [
      "KINDS",
      "counts",
      "running",
      "trimSteps",
      "thinkingSince",
      "countThinking",
      "beginTurn",
      "closeSteps",
      "closePrivateSpan",
      "noteVisibility",
      "privateStep",
      "endTurn",
      "activityEvent"
    ]
  },
  "applied-trace.js": {
    "trial": 36,
    "job": "Log when an event was applied",
    "names": [
      "UUID_RE",
      "defaultTraceLogger",
      "traceLoggerFor",
      "isConsistentTiming",
      "emitAppliedTrace"
    ]
  },
  "quota-pools.js": {
    "trial": 13,
    "job": "Tell which quota pool a start uses",
    "names": [
      "validPool",
      "splitStart",
      "splitProvider"
    ]
  },
  "follow-up-prompts.js": {
    "trial": 61,
    "job": "Text of automatic follow-ups, and which waiting messages are pinned",
    "names": [
      "REFUSAL_RECOVERY_SOURCE",
      "EMPTY_TURN_RECOVERY_SOURCE",
      "REFUSAL_CONTEXT_TOOLS",
      "emptyTurnFollowUpText",
      "refusalFollowUpText",
      "isRealQueuedInput",
      "isPinnedQueueEntry",
      "dropUnpinnedRefusalFollowUps",
      "isUnresolvedPinnedEntry"
    ]
  },
  "public-view.js": {
    "trial": 87,
    "job": "What the browser may see of an agent and its waiting messages",
    "names": [
      "isPublicEntry",
      "refusedBeforeTypingWrite",
      "publicQueueEntry",
      "publicQueues",
      "publicSession"
    ]
  },
  "tool-status.js": {
    "trial": 73,
    "job": "Record project tool problems and their card",
    "names": [
      "PROJECT_TOOLS_TITLE",
      "projectToolProblems",
      "applyProjectTools",
      "refreshProjectTools"
    ]
  },
  "placement.js": {
    "trial": 236,
    "job": "Choose the provider, account, model and effort",
    "names": [
      "SESSION_ROLES",
      "resolveModel",
      "resolveScout",
      "checkEffort",
      "helperEligible",
      "HELPER_PROVIDER_ERROR",
      "checkWorkerTier",
      "choosePlacement",
      "replacementPlacement",
      "preparePlacement"
    ]
  },
  "start-request.js": {
    "trial": 157,
    "job": "Build a start and send it to the machine",
    "names": [
      "newSessionName",
      "START_TIMEOUT_MS",
      "assertLaunchQuota",
      "recordStartFailure",
      "invalidateNativeProgram",
      "startOnMachine",
      "UNANSWERED",
      "baseField",
      "sessionProject",
      "buildStartBody",
      "checkedBuildStart",
      "provisionBuild"
    ]
  },
  "start-checks.js": {
    "trial": 144,
    "job": "Rules for who may start what, and how a waiting start is recorded",
    "names": [
      "ALLOWED_START",
      "adoptLeadReceipt",
      "hasChosenBase",
      "hasUnansweredBuild",
      "isBuildChild",
      "assertBuildStarter",
      "standaloneBuild",
      "WAIT_FIELDS",
      "setWaitDetail",
      "clearWait",
      "projectLeadStart",
      "pendingNativeRole",
      "applyProjectLeadCapabilities",
      "comparisonPlan",
      "assertWorkerTask",
      "bindComparisonChild",
      "restoreLeadSelection"
    ]
  },
  "start-split.js": {
    "trial": 91,
    "job": "Starts that draw on a split quota",
    "names": [
      "SPLIT_TUPLE",
      "dispatchAttempt",
      "frozenTuple",
      "splitPlacement",
      "retireSplitStart",
      "splitTargetGate",
      "admittedSplitReceipt",
      "holdSplitStart",
      "heldSplitStart"
    ]
  },
  "start-resume.js": {
    "trial": 223,
    "job": "Resume a start the machine never answered",
    "names": [
      "resumeSplitStart",
      "resumeUnanswered",
      "adoptUnanswered"
    ]
  },
  "start.js": {
    "trial": 466,
    "job": "Start an agent",
    "names": [
      "startSession",
      "startSessionAttempt",
      "finishStart"
    ]
  },
  "waiting-starts.js": {
    "trial": 95,
    "job": "Retry starts that are waiting",
    "names": [
      "awaitingWaitingReceipt",
      "retryWaiting"
    ]
  },
  "readiness.js": {
    "trial": 65,
    "job": "Decide that an agent is ready or idle",
    "names": [
      "markIdleIfFresh",
      "recoverRosterReady",
      "hasUntrackedStartupTurn",
      "matchesStartupCompletion"
    ]
  },
  "queue.js": {
    "trial": 285,
    "job": "Add, take back and restore waiting messages",
    "names": [
      "restoreUnresolvedEntriesToOriginals",
      "refreshRestartContextEntry",
      "enqueue",
      "isTakeBackableUserEntry",
      "takeBack",
      "migrateSettledEndedLeadQueues"
    ]
  },
  "reports.js": {
    "trial": 124,
    "job": "Pass a helper's report to whoever started it",
    "names": [
      "deliverReport",
      "settleMatchedReport"
    ]
  },
  "delivery-gates.js": {
    "trial": 144,
    "job": "Decide whether a message may be sent now",
    "names": [
      "COMPACT_HOLD_TIMEOUT_MS",
      "isCodexSession",
      "isManagedTurnEligibleSession",
      "needsRestartEndEvidence",
      "isCompacting",
      "held",
      "isLegacyAmbiguousHead",
      "deliveryBlockReason",
      "canDeliver",
      "isValidGeneration",
      "filterDeliveryHead",
      "hasSuccessionWork"
    ]
  },
  "usage-holds.js": {
    "trial": 101,
    "job": "Hold messages at a usage limit and release them",
    "names": [
      "hasNativeUsageHold",
      "restoreNativeUsageDeadline",
      "LIMIT_ROOM_MS",
      "limitRoomAsked",
      "limitRoomDue",
      "checkNativeUsageHold",
      "settleExpiredLimit",
      "releaseLimits"
    ]
  },
  "deliver.js": {
    "trial": 312,
    "job": "Send the next waiting message",
    "names": [
      "deliver"
    ]
  },
  "deliver-legacy.js": {
    "trial": 334,
    "job": "Sends without a saved receipt",
    "names": [
      "isDefiniteLegacyPreEffectError",
      "performLegacySubmit",
      "applyLegacyResult",
      "applyFirstDeliveryEffects",
      "recordDelivery"
    ]
  },
  "deliver-enrolled.js": {
    "trial": 455,
    "job": "Sends with a saved receipt",
    "names": [
      "publishSubmission",
      "enrolledAccountLimit",
      "deliverEnrolled",
      "applyEnrolledResult",
      "deliverInitialization"
    ]
  },
  "delivery-wakes.js": {
    "trial": 185,
    "job": "Run sends outside the thread lock and wake waiting messages",
    "names": [
      "splitStates",
      "MAX_ORDINARY_WAKES",
      "splitState",
      "splitFence",
      "runSplitJob",
      "selectTurnInput",
      "collectTurnInput",
      "wakeOrdinary",
      "isFollowUpdateDispatching",
      "releaseTransferred"
    ]
  },
  "send-now.js": {
    "trial": 125,
    "job": "Send now, and moving a message to the front",
    "names": [
      "requestSendNow",
      "sendNow",
      "prioritize"
    ]
  },
  "manual-retry.js": {
    "trial": 55,
    "job": "Retry a message or agent check when the user asks",
    "names": [
      "retryHeadIdentity",
      "retryOrdinaryHead",
      "retryRosterReadiness"
    ]
  },
  "queue-retries.js": {
    "trial": 210,
    "job": "Retry waiting messages on a timer",
    "names": [
      "canRecover",
      "recoverManagedTurn",
      "needsQueueRetry",
      "queueRetrySlots",
      "MAX_QUEUE_RETRY_SLOTS",
      "retryQueues"
    ]
  },
  "message-watch.js": {
    "trial": 148,
    "job": "Check that a sent message really started a turn",
    "names": [
      "activeWatchCalls",
      "watchedRoute",
      "messageStartCapability",
      "watchPolicy",
      "releaseWatchBusy",
      "tickMessageStart",
      "startWatchedDelivery"
    ]
  },
  "switching.js": {
    "trial": 80,
    "job": "Move an agent to another account",
    "names": [
      "CARRY_ON",
      "restoreSwitchLimit",
      "rollbackOrdinarySwitch",
      "requestSwitch",
      "tryDeferredAutoSwitch"
    ]
  },
  "verifier-recovery.js": {
    "trial": 405,
    "job": "Open, settle and recover verification rounds",
    "names": [
      "verificationOpen",
      "applyOmissionReceipt",
      "confirmSlot2Stopped",
      "deliverComparisonOmission",
      "verificationOmit",
      "recoveryForStart",
      "prepareRecovery",
      "exactRecoveryReceipt",
      "dispatchRecovery",
      "applyStagedRecovery",
      "settleRecovery",
      "replayRecoveryStarts",
      "verificationSettle",
      "comparisonAttemptsToClose",
      "closeComparisonAttempts",
      "retryVerifierRegistrations",
      "retryComparisonOmissions"
    ]
  },
  "agent-requests.js": {
    "trial": 208,
    "job": "Requests agents make about other agents",
    "names": [
      "sessionRequest",
      "replacedWorker"
    ]
  },
  "stop.js": {
    "trial": 212,
    "job": "Stop an agent and tell its starter",
    "names": [
      "legacyStopNeedsProof",
      "exactStopped",
      "confirmOriginalStopped",
      "stopManagedSession",
      "stopHelperWithRoster",
      "finishManagedStop",
      "notifyEnded",
      "cancelPostVerifySessions",
      "needsPostVerifyCancel",
      "stopSession"
    ]
  },
  "work-reads.js": {
    "trial": 45,
    "job": "Read a thread for background work",
    "names": [
      "readThreadForWork",
      "readSnapshotForWork",
      "retirementFenced"
    ]
  },
  "roster-poll.js": {
    "trial": 192,
    "job": "Notice agents that ended",
    "names": [
      "liveNames",
      "rosterWork",
      "MAX_ROSTER_SLOTS",
      "pollDead"
    ]
  },
  "reconcile.js": {
    "trial": 149,
    "job": "Restore threads after an app restart",
    "names": [
      "reconcileLeadThread",
      "reconcileStartup"
    ]
  },
  "event.js": {
    "trial": 40,
    "job": "Run the steps for one agent event",
    "names": [
      "event"
    ]
  },
  "event-continue.js": {
    "trial": 6,
    "job": "The signal to go on to the next step",
    "names": []
  },
  "event-intake.js": {
    "trial": 348,
    "job": "Load, check and classify an event",
    "names": []
  },
  "event-limits.js": {
    "trial": 214,
    "job": "Readings and usage limits",
    "names": []
  },
  "event-turns.js": {
    "trial": 307,
    "job": "Failed, ready and ended turns",
    "names": [
      "launchDiffers"
    ]
  },
  "event-finish.js": {
    "trial": 301,
    "job": "Prompts, bookkeeping, save and deliver",
    "names": [
      "requestCompact"
    ]
  }
};
Object.defineProperty(module.exports, 'steps', { value: [
  {
    "name": "openEvent",
    "file": "event-intake.js",
    "anchor": "const thread = loadedThread || await hub.thread(payload.thread_id);"
  },
  {
    "name": "checkLaunch",
    "file": "event-intake.js",
    "anchor": "const target = session(thread, payload.session);"
  },
  {
    "name": "routeSideEvents",
    "file": "event-intake.js",
    "anchor": "if (require('./archive-confirmed.js').closed(thread)) {"
  },
  {
    "name": "classifyTurn",
    "file": "event-intake.js",
    "anchor": "const deliveryTargets = new Set();"
  },
  {
    "name": "matchTurn",
    "file": "event-intake.js",
    "anchor": "if (type === 'ready' && !target.switching && payload.pane_generation != null && target.pane_generation != null && payload.pane_generation < target.pane_generation) return { ok: true };"
  },
  {
    "name": "recordReadings",
    "file": "event-limits.js",
    "anchor": "let reportWork;"
  },
  {
    "name": "attributeLimit",
    "file": "event-limits.js",
    "anchor": "let limit = structured ? payload.reading?.limited_until : type === 'limit-hit' ? payload.limited_until : payload.reading?.limited_until;"
  },
  {
    "name": "applyLimit",
    "file": "event-limits.js",
    "anchor": "let resumeExpiredLimit = false;"
  },
  {
    "name": "applyFailure",
    "file": "event-turns.js",
    "anchor": "if (type === 'turn-failed') {"
  },
  {
    "name": "applyReady",
    "file": "event-turns.js",
    "anchor": "if (type === 'switch-failed') {"
  },
  {
    "name": "applyTurnEnd",
    "file": "event-turns.js",
    "anchor": "if (turnEnded) {"
  },
  {
    "name": "applyPrompt",
    "file": "event-finish.js",
    "anchor": "if (type === 'compact-ended') {"
  },
  {
    "name": "settleTurnEnd",
    "file": "event-finish.js",
    "anchor": "const appliedLimit = Boolean(limit && Number.isFinite(Date.parse(limit)));"
  },
  {
    "name": "finishTurn",
    "file": "event-finish.js",
    "anchor": "let compact = false;"
  },
  {
    "name": "saveAndDeliver",
    "file": "event-finish.js",
    "anchor": "await hub.save(thread);"
  }
] });

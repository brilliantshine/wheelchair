'use strict';
// Spec "Agents start and stop sessions", "Prompts mid-run", and Edge cases.
const { applyProjectLeadCapabilities, setWaitDetail, clearWait, ALLOWED_START, adoptLeadReceipt } = require('./sessions/start-checks');
const { awaitingWaitingReceipt, retryWaiting } = require('./sessions/waiting-starts');
const { COMPACT_HOLD_TIMEOUT_MS, isCompacting, canDeliver, deliveryBlockReason, hasSuccessionWork } = require('./sessions/delivery-gates');
const { SESSION_ROLES, resolveModel, resolveScout, preparePlacement, replacementPlacement } = require('./sessions/placement');
const { deliver } = require('./sessions/deliver');
const { deliverInitialization } = require('./sessions/deliver-enrolled');
const { retryOrdinaryHead, retryRosterReadiness, retryHeadIdentity } = require('./sessions/manual-retry');
const { wakeOrdinary, isFollowUpdateDispatching, releaseTransferred } = require('./sessions/delivery-wakes');
const { enqueue, takeBack, mayHaveBeenSent, isTakeBackableUserEntry, restoreUnresolvedEntriesToOriginals, migrateSettledEndedLeadQueues, refreshRestartContextEntry } = require('./sessions/queue');
const { event } = require('./sessions/event');
const { cancelPostVerifySessions, needsPostVerifyCancel, notifyEnded, stopManagedSession, exactStopped, confirmOriginalStopped } = require('./sessions/stop');
const { needsQueueRetry, retryQueues } = require('./sessions/queue-retries');
const { pollDead } = require('./sessions/roster-poll');
const { reconcileLeadThread, reconcileStartup } = require('./sessions/reconcile');
const { settleMatchedReport } = require('./sessions/reports');
const { recoveryForStart, prepareRecovery, dispatchRecovery, settleRecovery, verificationSettle, replayRecoveryStarts, verificationOpen, verificationOmit } = require('./sessions/verifier-recovery');
const { applyProjectTools, refreshProjectTools } = require('./sessions/tool-status');
const { startOnMachine, recordStartFailure, newSessionName, buildStartBody, sessionProject } = require('./sessions/start-request');
const { splitTargetGate, admittedSplitReceipt } = require('./sessions/start-split');
const { sendNow, requestSendNow } = require('./sessions/send-now');
const { releaseLimits, settleExpiredLimit } = require('./sessions/usage-holds');
const { publicQueues, publicSession } = require('./sessions/public-view');
const { beginTurn, endTurn, noteVisibility } = require('./sessions/turns');
const { markIdleIfFresh } = require('./sessions/readiness');
const { session } = require('./sessions/session-lookup');
const { sessionRequest } = require('./sessions/agent-requests');
const { startSession } = require('./sessions/start');
const { resumeUnanswered } = require('./sessions/start-resume');

module.exports = {
  applyProjectLeadCapabilities,
  awaitingWaitingReceipt,
  setWaitDetail,
  clearWait,
  COMPACT_HOLD_TIMEOUT_MS,
  isCompacting,
  ALLOWED_START,
  SESSION_ROLES,
  deliver,
  deliverInitialization,
  retryOrdinaryHead,
  retryRosterReadiness,
  retryHeadIdentity,
  wakeOrdinary,
  isFollowUpdateDispatching,
  releaseTransferred,
  canDeliver,
  deliveryBlockReason,
  hasSuccessionWork,
  enqueue,
  event,
  cancelPostVerifySessions,
  needsPostVerifyCancel,
  needsQueueRetry,
  pollDead,
  reconcileLeadThread,
  reconcileStartup,
  retryQueues,
  settleMatchedReport, recoveryForStart, prepareRecovery, dispatchRecovery, settleRecovery, verificationSettle, replayRecoveryStarts,
  retryWaiting,
  applyProjectTools,
  refreshProjectTools,
  startOnMachine,
  recordStartFailure,
  splitTargetGate,
  admittedSplitReceipt,
  notifyEnded,
  sendNow, requestSendNow,
  takeBack,
  mayHaveBeenSent,
  isTakeBackableUserEntry,
  releaseLimits,
  settleExpiredLimit,
  publicQueues,
  publicSession,
  newSessionName,
  resolveModel,
  resolveScout,
  preparePlacement,
  replacementPlacement,
  buildStartBody,
  sessionProject,
  adoptLeadReceipt,
  beginTurn,
  endTurn,
  noteVisibility,
  markIdleIfFresh,
  session,
  sessionRequest,
  verificationOpen,
  verificationOmit,
  startSession,
  resumeUnanswered,
  stopManagedSession,
  exactStopped,
  confirmOriginalStopped,
  restoreUnresolvedEntriesToOriginals,
  migrateSettledEndedLeadQueues,
  refreshRestartContextEntry,
};

#!/usr/bin/env node
'use strict';

// Independent, one-time evidence for the service split. See machine/AGENTS.md
// for the current ownership of the resulting files.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function parser() {
  if (!process.env.WHEELCHAIR_LINT_MODULES) throw Error('WHEELCHAIR_LINT_MODULES is not set');
  return require(path.join(process.env.WHEELCHAIR_LINT_MODULES, 'espree'));
}

function clean(value) {
  if (Array.isArray(value)) return value.map(clean);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !['range', 'loc', 'start', 'end', 'raw', 'tokens', 'comments'].includes(key))
    .map(([key, child]) => [key, clean(child)]));
}

function parse(source, file) {
  const ast = parser().parse(source, { ecmaVersion: 'latest', sourceType: 'script', range: true, loc: true, comment: true, tokens: true });
  return { source, file, ast };
}

function item(unit, node, name, kind, previousEnd = 0) {
  const within = entry => entry.range[0] >= node.range[0] && entry.range[1] <= node.range[1];
  const leading = entry => entry.range[0] >= previousEnd && entry.range[1] <= node.range[0];
  return { name, kind, file: unit.file, node, tree: clean(node),
    tokens: unit.ast.tokens.filter(within).map(t => [t.type, t.value]),
    comments: unit.ast.comments.filter(c => within(c) || leading(c)).map(c => [c.type, c.value]),
    commentRanges: unit.ast.comments.filter(c => within(c) || leading(c)).map(c => c.range.join(':')) };
}

function items(unit) {
  const result = [];
  function classMembers(node) {
    let end = node.body.range[0];
    for (const member of node.body.body) {
      const name = member.key?.name ?? member.key?.value ?? member.type;
      result.push(item(unit, member, name, 'method', end));
      end = member.range[1];
    }
  }
  let previousEnd = 0;
  for (const node of unit.ast.body) {
    if (node.type === 'ClassDeclaration') {
      classMembers(node);
    } else if (node.type === 'ExpressionStatement' && node.expression.type === 'AssignmentExpression' && node.expression.right.type === 'ClassExpression') {
      classMembers(node.expression.right);
    } else if (node.type === 'FunctionDeclaration') {
      result.push(item(unit, node, node.id.name, 'function', previousEnd));
    } else if (node.type === 'VariableDeclaration') {
      for (const declaration of node.declarations) {
        if (declaration.init?.type === 'ClassExpression') { classMembers(declaration.init); continue; }
        if (declaration.id.type === 'Identifier' && !(declaration.init?.type === 'CallExpression' && declaration.init.callee?.name === 'require')) result.push(item(unit, declaration, declaration.id.name, 'constant', previousEnd));
      }
    }
    previousEnd = node.range[1];
  }
  return result;
}

function loadResult(root, baseUnit, testOnly = false) {
  const files = ['machine/service.js'], errors = [];
  const dir = path.join(root, 'machine/lib/service');
  try { if (fs.existsSync(dir)) for (const name of fs.readdirSync(dir).filter(n => n.endsWith('.js')).sort()) files.push(`machine/lib/service/${name}`); }
  catch (error) { errors.push(`module machine/lib/service: ${error.message}`); }
  const resultUnits = [];
  for (const file of files) {
    try { resultUnits.push(parse(fs.readFileSync(path.join(root, file), 'utf8'), file)); }
    catch (error) { errors.push(`module ${file}: ${error.message}`); }
  }
  return { baseUnit, resultUnits, baseItems: items(baseUnit), resultItems: resultUnits.flatMap(items), testOnly, errors };
}

function load(base, root) {
  const repository = path.join(__dirname, '../../..');
  const source = execFileSync('git', ['show', `${base}:machine/service.js`], { cwd: repository, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  return loadResult(root, parse(source, 'machine/service.js'));
}

module.exports = { clean, parse, item, items, load };

// S1 method ownership, independent of the split generator.
const METHOD_FILES = {
  "withThreadLock": "state.js",
  "withSessionLock": "state.js",
  "withHookLock": "state.js",
  "getManagedTurnKey": "state.js",
  "persistSessions": "state.js",
  "persistArchiveMarkers": "state.js",
  "persistSuccession": "state.js",
  "persistRetiredRestarts": "state.js",
  "retireKey": "state.js",
  "isRetiredStart": "state.js",
  "isDurablyRetired": "state.js",
  "ensureRetiredPersisted": "state.js",
  "log": "state.js",
  "secret": "state.js",
  "authorize": "state.js",
  "periodic": "state.js",
  "adapterFor": "state.js",
  "launchDiagnostic": "state.js",
  "tmux": "tmux.js",
  "tmuxPath": "tmux.js",
  "managed": "tmux.js",
  "pane": "tmux.js",
  "sessionName": "tmux.js",
  "liveTmux": "tmux.js",
  "isAgentLive": "tmux.js",
  "liveNativeNames": "tmux.js",
  "heldNativeNames": "tmux.js",
  "rawLocked": "tmux.js",
  "raw": "tmux.js",
  "rawKeys": "tmux.js",
  "init": "startup.js",
  "recoverFromTmux": "startup.js",
  "reconcileLostWorkers": "startup.js",
  "reconcileLostLeadPanes": "startup.js",
  "prepareOfflineHooksForSession": "startup.js",
  "prepareOfflineHooks": "startup.js",
  "sweepTmp": "cleanup.js",
  "comparisonSourceHeld": "cleanup.js",
  "removeVerifierCheckout": "cleanup.js",
  "retryWindowsRetirement": "cleanup.js",
  "retireVerifierCheckout": "cleanup.js",
  "sweepAgyTools": "cleanup.js",
  "removeMcpConfig": "cleanup.js",
  "comparisonCleanup": "cleanup.js",
  "deferComparisonWorkerCleanup": "cleanup.js",
  "removeWorkerWorktree": "cleanup.js",
  "reserveUpload": "uploads.js",
  "upload": "uploads.js",
  "validateUploadSelection": "uploads.js",
  "requireCompletedHandoff": "uploads.js",
  "openStoredUpload": "uploads.js",
  "resolveUploads": "uploads.js",
  "handoffUploads": "uploads.js",
  "uploadCaptureSources": "uploads.js",
  "uploadCredentialPaths": "uploads.js",
  "openCardSource": "uploads.js",
  "openAttachmentSource": "uploads.js",
  "authorizeSpecialAttachment": "uploads.js",
  "readAttachment": "uploads.js",
  "copyCardSource": "uploads.js",
  "copyImage": "uploads.js",
  "copyFile": "uploads.js",
  "archiveInputClosed": "succession.js",
  "assertSuccessionOpen": "succession.js",
  "assertSuccessionInput": "succession.js",
  "succession": "succession.js",
  "applySuccession": "succession.js",
  "checkoutKey": "worktrees.js",
  "refuseSharedWorktree": "worktrees.js",
  "projectLead": "worktrees.js",
  "createPlanningWorktree": "worktrees.js",
  "removePlanningCheckout": "worktrees.js",
  "sweepPlanningCheckouts": "worktrees.js",
  "createWorktree": "worktrees.js",
  "createMultiWorktree": "worktrees.js",
  "rollbackMulti": "worktrees.js",
  "baseProblem": "worktrees.js",
  "requireBase": "worktrees.js",
  "inRepoQueue": "worktrees.js",
  "startDefault": "worktrees.js",
  "checkoutDefault": "worktrees.js",
  "defaultBranch": "worktrees.js",
  "threadWorktree": "worktrees.js",
  "transferWorkerWorktree": "worktrees.js",
  "waitForHarnessInstall": "tool-prep-runs.js",
  "getUnityPrep": "tool-prep-runs.js",
  "getUvxPrep": "tool-prep-runs.js",
  "toolPreparationCommand": "tool-prep-runs.js",
  "validProjectToolsState": "tool-prep-runs.js",
  "updateProjectTools": "tool-prep-runs.js",
  "abortToolRuns": "tool-prep-runs.js",
  "comparisonInput": "comparison-launch.js",
  "checkPlannedVerifier": "comparison-launch.js",
  "validateCaptureGrant": "comparison-launch.js",
  "comparisonPaneMatches": "comparison-launch.js",
  "hasManagedLaunch": "comparison-launch.js",
  "replacementWorker": "comparison-launch.js",
  "checkReplacementWorker": "comparison-launch.js",
  "confirmComparisonLaunch": "comparison-launch.js",
  "confirmNativeLaunch": "comparison-launch.js",
  "verifierLaunchIdentity": "comparison-launch.js",
  "verifierReplacement": "comparison-launch.js",
  "comparisonLaunchState": "comparison-launch.js",
  "comparisonReceipt": "comparison-launch.js",
  "recoveryLaunchReceipt": "comparison-launch.js",
  "recordRecoveryRefusal": "comparison-launch.js",
  "start": "start.js",
  "requireStoppedNativeLeads": "start.js",
  "startNamed": "start.js",
  "retireIfUnadmitted": "start.js",
  "finishUnadmittedRetirement": "start.js",
  "settleStart": "start.js",
  "cancelPlanning": "start.js",
  "commandFor": "launch.js",
  "launchEnv": "launch.js",
  "manifestFor": "launch.js",
  "startIn": "launch.js",
  "prepareLaunch": "launch.js",
  "assertProtectedIdle": "switch.js",
  "switchSession": "switch.js",
  "acceptSwitch": "switch.js",
  "getSwitchStatus": "switch.js",
  "recoverProtectedSwitches": "switch.js",
  "runSwitch": "switch.js",
  "failedResume": "switch.js",
  "checkFreshProviderRunForTerminal": "accounts.js",
  "modelCatalog": "accounts.js",
  "admitSplit": "accounts.js",
  "observeSplitStatus": "accounts.js",
  "loginRecord": "accounts.js",
  "startLogin": "accounts.js",
  "loginPane": "accounts.js",
  "loginState": "accounts.js",
  "sessionList": "status.js",
  "pollStatus": "status.js",
  "readStatus": "status.js",
  "statusInventory": "status.js",
  "status": "status.js",
  "launchPath": "status.js",
  "checkVersion": "status.js",
  "versionGate": "status.js",
  "managedStatus": "status.js",
  "cliStatus": "status.js",
  "preview": "status.js",
  "projects": "status.js",
  "readyText": "readiness.js",
  "dismissSafeOverlay": "readiness.js",
  "fatalKimi": "readiness.js",
  "stopFatal": "readiness.js",
  "checkStartupExit": "readiness.js",
  "reconcilePiExits": "readiness.js",
  "checkReady": "readiness.js",
  "pollReadiness": "readiness.js",
  "pollTerminalReadiness": "readiness.js",
  "pollTrust": "readiness.js",
  "settleUntrackedPromptClear": "readiness.js",
  "checkPrompt": "readiness.js",
  "retryPiStartupEnter": "readiness.js",
  "asideScope": "turn-activity.js",
  "bindTranscript": "turn-activity.js",
  "pollTurns": "turn-activity.js",
  "pollSteps": "turn-activity.js",
  "pollInternalAgents": "turn-activity.js",
  "readSteps": "turn-activity.js",
  "readActivitySample": "turn-activity.js",
  "sampleActivity": "turn-activity.js",
  "finishActivitySample": "turn-activity.js",
  "buildImplicitSourceEvidence": "turn-activity.js",
  "reconcileEnrolledInterrupt": "turn-activity.js",
  "clearCompactionInput": "compaction.js",
  "stopCompactionWatcher": "compaction.js",
  "finishCompaction": "compaction.js",
  "recoverCompactions": "compaction.js",
  "watchCompaction": "compaction.js",
  "compact": "compaction.js",
  "messageStartFile": "message-start-records.js",
  "messageStartRecord": "message-start-records.js",
  "indexMessageStart": "message-start-records.js",
  "hasMessageStart": "message-start-records.js",
  "isWatchedSubmitId": "message-start-records.js",
  "messageStartController": "message-start-records.js",
  "messageStartKnown": "message-start-records.js",
  "withMessageStartLock": "message-start-records.js",
  "messageStartRoute": "message-start-records.js",
  "messageStartRouteLocked": "message-start-records.js",
  "sampleMessageStarts": "message-start-records.js",
  "submit": "submit.js",
  "managedSubmit": "submit.js",
  "managedRecover": "submit.js",
  "prepareStructuredCompletion": "submit.js",
  "pollStructuredHooks": "submit.js",
  "runSubmit": "submit.js",
  "legacySubmitPane": "submit-records.js",
  "assertLegacyComposer": "submit-records.js",
  "clearSubmitState": "submit-records.js",
  "confirmLegacyHelperStop": "submit-records.js",
  "dropLegacyAttempt": "submit-records.js",
  "retainedLegacySubmit": "submit-records.js",
  "retainLegacySubmitsOnStop": "submit-records.js",
  "transferLegacyForTypingLocked": "submit-records.js",
  "pruneHistoricalProtectedSubmits": "submit-records.js",
  "getSubmissionStatus": "submit-records.js",
  "retainedFollowUpdate": "follow-updates.js",
  "updateRetainedFollowUpdate": "follow-updates.js",
  "followUpdateResponse": "follow-updates.js",
  "checkFollowUpdateEvidence": "follow-updates.js",
  "settleFollowUpdatesOnTurnEnd": "follow-updates.js",
  "submitFollowUpdate": "follow-updates.js",
  "stopFollowUpdate": "follow-updates.js",
  "assertFollowUpdateStopTarget": "follow-updates.js",
  "admitFollowUpdateStop": "follow-updates.js",
  "enterCleanup": "stop.js",
  "withCleanupAdmission": "stop.js",
  "recoveryStopConfirmed": "stop.js",
  "stopForVerifierRecovery": "stop.js",
  "stop": "stop.js",
  "finalizeConfirmedStop": "stop.js",
  "restartSession": "stop.js",
  "finishRestartCleanup": "stop.js",
  "archiveFenced": "archive.js",
  "archiveCommit": "archive.js",
  "teardownWorktrees": "archive.js",
  "archive": "archive.js",
  "archiveScope": "archive.js",
  "archiveLegacy": "archive.js",
  "copyTranscript": "transcripts.js",
  "sweepCopyHashes": "transcripts.js",
  "copyTranscriptNow": "transcripts.js",
  "transcriptRevision": "transcripts.js",
  "transcriptProof": "transcripts.js",
  "readTranscript": "transcripts.js",
  "transcript": "transcripts.js",
  "emitEvent": "spool.js",
  "hasSpooledEvent": "spool.js",
  "spoolWaiting": "spool.js",
  "spool": "spool.js",
  "orderTime": "spool.js",
  "deliveryId": "spool.js",
  "rejectSpool": "spool.js",
  "spoolOwner": "spool.js",
  "spoolActive": "spool.js",
  "drainSpool": "spool.js",
  "pendingWorkerReports": "spool.js",
  "spoolHeads": "spool.js",
  "runSpoolPass": "spool.js",
  "retryComparisonWorkerResults": "spool.js",
  "relayComparisonWorkerResult": "spool.js",
  "drainSpoolNow": "spool.js",
  "forwardSession": "spool.js",
  "verifierReportCandidate": "verifier-stops.js",
  "verifierReportRawStops": "verifier-stops.js",
  "stageRawEvent": "verifier-stops.js",
  "admitVerifierReportStop": "verifier-stops.js",
  "settlePausedVerifierStop": "verifier-stops.js",
  "hook": "hooks.js",
  "gitPath": "git.js",
  "mergeInProgress": "git.js",
  "rebaseInProgress": "git.js",
  "gitBusy": "git.js",
  "git": "git.js",
  "gitOperation": "git.js",
  "publishCommittedProgress": "git.js",
  "pushesDrained": "handoff.js",
  "fetchHandoffBranch": "handoff.js",
  "handoff": "handoff.js",
  "handoffAction": "handoff.js",
  "updateFile": "update.js",
  "updateState": "update.js",
  "updateServing": "update.js",
  "updateCanonical": "update.js",
  "updateCheck": "update.js",
  "updateApply": "update.js"
};

const PLAIN_FILES = Object.fromEntries(Object.entries({
  'constants.js': 'ROOT DEFAULT_STATE HUB_HEADER TOKEN_HEADER UPLOAD_LIMIT IMAGE_TYPES COMPARISON_ROLES COMPARISON_TMUX_INSTANCE COMPARISON_SCOPE_ENTERED PREVIEW_TIMEOUT_MS INSTALL_POLL_MS INSTALL_WAIT_LIMIT_MS',
  'values.js': 'die json listWords stripAnsi shellQuote threadName safeName validSlug storedName uploadName accountDir',
  'files.js': 'mkdir atomicWrite readJson',
  'http.js': 'bodyOf send requestJson',
  'run-command.js': 'command commandAsync gitIdentityArgs',
  'adapters.js': 'defaultAccount machineKeyedTools isSafeEffort adapters',
  'repositories.js': 'normalizeGithubOrigin sentBase prBaseArgs linkInstalledPackages',
  'plan-files.js': 'planFiles gitAsync PLAN_FILES ARCHIVED_ARTIFACT',
  'submissions.js': 'isProtectedSubmit consumedStructuredSubmission legacyAttempt legacySubmission legacyTransferResult submitBinding sameSubmitBinding textDigest submitEvidence recordSessionSubmit',
  'session-view.js': 'publicSession paneSnapshot',
  'start-options.js': 'composeRolePrompt startOptions PERMISSION_MODES CODEX_MODES EFFORTS ROLE_CARDS ROLE_REALISM ROLE_REPO_LAW',
  'transcripts.js': 'COPY_HASHES_IDLE_MS MAX_TRANSCRIPT_PROOFS MAX_TRANSCRIPT_ENDS',
  'startup.js': 'maybeTailscaleIp',
}).flatMap(([file, names]) => names.split(' ').map(name => [name, file])));

function expectedFile(entry) {
  if (['constructor', 'listen', 'parseArgs'].includes(entry.name)) return 'machine/service.js';
  const name = entry.kind === 'method' ? Object.hasOwn(METHOD_FILES, entry.name) ? METHOD_FILES[entry.name] : undefined : Object.hasOwn(PLAIN_FILES, entry.name) ? PLAIN_FILES[entry.name] : undefined;
  return name && `machine/lib/service/${name}`;
}

function mismatch(a, b) {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const diff = mismatch(a[i], b[i]);
      if (diff) return `[${i}]${diff}`;
    }
    return null;
  } else if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const diff = mismatch(a[key], b[key]);
      if (diff) return `.${key}${diff}`;
    }
    return null;
  }
  return ` expected ${JSON.stringify(a)} got ${JSON.stringify(b)}`;
}

module.exports.METHOD_FILES = METHOD_FILES;
module.exports.PLAIN_FILES = PLAIN_FILES;

// Exact permitted edits in the base items. Each entry must be consumed.
const DIFFERENCES = [
  {
    "item": "getUnityPrep",
    "before": "./lib/uvx-prep",
    "after": "../uvx-prep",
    "count": 1
  },
  {
    "item": "getUvxPrep",
    "before": "./lib/uvx-prep",
    "after": "../uvx-prep",
    "count": 1
  },
  {
    "item": "openAttachmentSource",
    "before": "./lib/native/selection",
    "after": "../native/selection",
    "count": 1
  },
  {
    "item": "readAttachment",
    "before": "./lib/native/attachments",
    "after": "../native/attachments",
    "count": 1
  },
  {
    "item": "init",
    "before": "./lib/native/selection",
    "after": "../native/selection",
    "count": 1
  },
  {
    "item": "init",
    "before": "./lib/native/lead",
    "after": "../native/lead",
    "count": 1
  },
  {
    "item": "authorize",
    "before": "./lib/native/build",
    "after": "../native/build",
    "count": 1
  },
  {
    "item": "createWorktree",
    "before": "./lib/native/journal",
    "after": "../native/journal",
    "count": 1
  },
  {
    "item": "replacementWorker",
    "before": "./lib/native/selection",
    "after": "../native/selection",
    "count": 1
  },
  {
    "item": "checkReplacementWorker",
    "before": "./lib/native/selection",
    "after": "../native/selection",
    "count": 1
  },
  {
    "item": "start",
    "before": "./lib/thread-round",
    "after": "../thread-round",
    "count": 2
  },
  {
    "item": "start",
    "before": "./lib/base-switch",
    "after": "../base-switch",
    "count": 2
  },
  {
    "item": "start",
    "before": "./lib/native/build",
    "after": "../native/build",
    "count": 1
  },
  {
    "item": "requireStoppedNativeLeads",
    "before": "./lib/native/selection",
    "after": "../native/selection",
    "count": 1
  },
  {
    "item": "startNamed",
    "before": "./lib/native/selection",
    "after": "../native/selection",
    "count": 1
  },
  {
    "item": "startIn",
    "before": "./lib/native/selection",
    "after": "../native/selection",
    "count": 1
  },
  {
    "item": "startIn",
    "before": "./lib/native/lead",
    "after": "../native/lead",
    "count": 1
  },
  {
    "item": "startIn",
    "before": "./lib/native/build",
    "after": "../native/build",
    "count": 1
  },
  {
    "item": "assertProtectedIdle",
    "before": "./lib/native/lifecycle",
    "after": "../native/lifecycle",
    "count": 1
  },
  {
    "item": "settleStart",
    "before": "./lib/native/journal",
    "after": "../native/journal",
    "count": 1
  },
  {
    "item": "restartSession",
    "before": "./lib/native/lifecycle",
    "after": "../native/lifecycle",
    "count": 1
  },
  {
    "item": "archiveCommit",
    "before": "./lib/base-switch",
    "after": "../base-switch",
    "count": 1
  },
  {
    "item": "archiveLegacy",
    "before": "./lib/base-switch",
    "after": "../base-switch",
    "count": 1
  },
  {
    "item": "comparisonCleanup",
    "before": "./lib/comparison-cleanup",
    "after": "../comparison-cleanup",
    "count": 1
  },
  {
    "item": "deferComparisonWorkerCleanup",
    "before": "./lib/comparison-cleanup",
    "after": "../comparison-cleanup",
    "count": 1
  },
  {
    "item": "git",
    "before": "./lib/thread-round",
    "after": "../thread-round",
    "count": 1
  },
  {
    "item": "git",
    "before": "./lib/base-switch",
    "after": "../base-switch",
    "count": 1
  },
  {
    "item": "gitOperation",
    "before": "./lib/native/shell",
    "after": "../native/shell",
    "count": 1
  },
  {
    "item": "gitOperation",
    "before": "./lib/native/edit",
    "after": "../native/edit",
    "count": 1
  },
  {
    "item": "gitOperation",
    "before": "./lib/thread-round",
    "after": "../thread-round",
    "count": 1
  },
  {
    "item": "gitOperation",
    "before": "./lib/native/documents",
    "after": "../native/documents",
    "count": 1
  },
  {
    "item": "gitOperation",
    "before": "./lib/native/integration",
    "after": "../native/integration",
    "count": 1
  },
  {
    "item": "gitOperation",
    "before": "./lib/base-switch",
    "after": "../base-switch",
    "count": 4
  },
  {
    "item": "status",
    "before": "./lib/native/selection",
    "after": "../native/selection",
    "count": 1
  },
  {
    "item": "handoffAction",
    "before": "./lib/base-switch",
    "after": "../base-switch",
    "count": 2
  },
  {
    "item": "ROOT",
    "before": "path.resolve(__dirname, '..')",
    "after": "path.resolve(__dirname, '..', '..', '..')",
    "count": 1
  },
  {
    "item": "startIn",
    "before": "path.join(__dirname, 'lib', 'verifier-launch-gate.js')",
    "after": "path.join(ROOT, 'machine', 'lib', 'verifier-launch-gate.js')",
    "count": 1
  },
  {
    "item": "prepareLaunch",
    "before": "path.join(__dirname, 'lib', 'env-launch.js')",
    "after": "path.join(ROOT, 'machine', 'lib', 'env-launch.js')",
    "count": 1
  },
  {
    "item": "checkPrompt",
    "before": "MachineService.prototype.emitEvent",
    "after": "SpoolMethods.prototype.emitEvent",
    "count": 1
  },
  {
    "item": "hook",
    "before": "MachineService.prototype.emitEvent",
    "after": "SpoolMethods.prototype.emitEvent",
    "count": 1
  }
];

function fragment(entry, source) {
  if (entry.kind === 'method') return `class Fragment {\n${source}\n}`;
  if (entry.kind === 'constant') return `const ${source};`;
  return source;
}

function normalizeRules(unit, node, rules) {
  const patches = [], counts = new Map();
  for (const rule of rules) {
    const isRequire = rule.before.startsWith('./') || rule.before.startsWith('../');
    const expected = isRequire ? null : clean(parse(`(${rule.after})`, 'allowed expression').ast.body[0].expression);
    let count = 0;
    walk(node, candidate => {
      if (isRequire) {
        if (candidate.type !== 'CallExpression' || candidate.callee.type !== 'Identifier' || candidate.callee.name !== 'require' || candidate.arguments.length !== 1 || candidate.arguments[0].type !== 'Literal' || candidate.arguments[0].value !== rule.after) return;
        const arg = candidate.arguments[0];
        patches.push({ start: arg.range[0] + 1, end: arg.range[1] - 1, text: rule.before });
      } else {
        if (mismatch(expected, clean(candidate))) return;
        patches.push({ start: candidate.range[0], end: candidate.range[1], text: rule.before });
      }
      count++;
    });
    counts.set(rule, count);
  }
  let text = unit.source.slice(...node.range);
  for (const patch of patches.sort((a, b) => b.start - a.start)) text = text.slice(0, patch.start - node.range[0]) + patch.text + text.slice(patch.end - node.range[0]);
  return { text, counts };
}

function compareItem(base, result, baseSource, resultSource, failures) {
  const rules = DIFFERENCES.filter(rule => rule.item === base.name);
  const normalized = normalizeRules({ source: resultSource }, result.node, rules);
  const after = normalized.text;
  for (const rule of rules) {
    const occurrences = normalized.counts.get(rule);
    if (occurrences !== rule.count) failures.push(`${base.name} ${result.file}: expected ${rule.count} occurrence(s) of ${JSON.stringify(rule.after)}, got ${occurrences}`);
  }
  const before = baseSource.slice(...base.node.range);
  try {
    const left = parse(fragment(base, before), base.file);
    const right = parse(fragment(result, after), result.file);
    const tokenDiff = mismatch(left.ast.tokens.map(t => [t.type, t.value]), right.ast.tokens.map(t => [t.type, t.value]));
    const treeDiff = mismatch(clean(left.ast), clean(right.ast));
    const commentDiff = mismatch(base.comments, result.comments);
    if (tokenDiff) failures.push(`${base.name} ${result.file}: token${tokenDiff}`);
    if (treeDiff) failures.push(`${base.name} ${result.file}: node${treeDiff}`);
    if (commentDiff) failures.push(`${base.name} ${result.file}: comment${commentDiff}`);
  } catch (error) { failures.push(`${base.name} ${result.file}: fragment parse ${error.message}`); }
}

function compareItems(data) {
  const failures = [];
  const baseItems = data.baseItems.filter(entry => entry.kind === 'method' ? entry.name !== 'handle' : true);
  const resultByName = new Map();
  for (const entry of data.resultItems) {
    if (!resultByName.has(entry.name)) resultByName.set(entry.name, []);
    resultByName.get(entry.name).push(entry);
  }
  for (const base of baseItems) {
    const expected = expectedFile(base);
    if (!expected) { failures.push(`${base.name} ${base.file}: no S1 assignment`); continue; }
    const candidates = (resultByName.get(base.name) || []).filter(entry => entry.kind === base.kind);
    if (candidates.length !== 1) { failures.push(`${base.name} ${expected}: expected one item, got ${candidates.length}`); continue; }
    const found = candidates[0];
    if (found.file !== expected) failures.push(`${base.name} ${found.file}: expected file ${expected}`);
    const unit = data.resultUnits.find(u => u.file === found.file);
    compareItem(base, found, data.baseUnit.source, unit.source, failures);
  }
  return failures;
}
module.exports.compareItems = compareItems;

const ROUTE_GROUPS = [
  {
    "name": "routeMachine",
    "file": "routes-machine.js",
    "anchor": "request.method === 'POST' && url.pathname === '/v1/report-logs'"
  },
  {
    "name": "routeProjectTools",
    "file": "routes-machine.js",
    "anchor": "request.method === 'POST' && url.pathname === '/v1/project-tools/unity-prep'"
  },
  {
    "name": "routeAccounts",
    "file": "routes-machine.js",
    "anchor": "request.method === 'POST' && ['/v1/projects/validate-multi', '/v1/projects/scan-folder', '/v1/threads/changed-repos'].includes(url.pathname)"
  },
  {
    "name": "routeThreads",
    "file": "routes-threads.js",
    "anchor": "request.method === 'POST' && url.pathname === '/v1/project-lead/refresh'"
  },
  {
    "name": "routeSession",
    "file": "routes-threads.js",
    "anchor": "pathBits[0] === 'v1' && pathBits[1] === 'sessions' && pathBits[2]"
  },
  {
    "name": "routeLeadInput",
    "file": "routes-threads.js",
    "anchor": "pathBits[0] === 'v1' && pathBits[1] === 'managed-turns' && pathBits[2] && pathBits.length === 4 && request.method === 'POST'"
  },
  {
    "name": "routeHubServices",
    "file": "routes-machine.js",
    "anchor": "request.method === 'POST' && url.pathname === '/v1/commands/start'"
  },
  {
    "name": "admitAgentRequest",
    "file": "routes.js",
    "anchor": "url.pathname.startsWith('/v1/agent/')"
  },
  {
    "name": "routeAgentFiles",
    "file": "routes-agent.js",
    "anchor": "request.method === 'POST' && url.pathname === '/v1/agent/attachment'"
  },
  {
    "name": "routeAgentCards",
    "file": "routes-agent.js",
    "anchor": "request.method === 'POST' && url.pathname === '/v1/agent/cards'"
  },
  {
    "name": "routeAgentTools",
    "file": "routes-agent.js",
    "anchor": "request.method === 'POST' && url.pathname === '/v1/agent/hooks'"
  },
  {
    "name": "routeAgentRelays",
    "file": "routes-agent.js",
    "anchor": "request.method === 'POST' && ['/v1/agent/assistant', '/v1/agent/project-lead', '/v1/agent/package', '/v1/agent/board'].includes(url.pathname)"
  },
  {
    "name": "routeAgentSessions",
    "file": "routes-agent.js",
    "anchor": "request.method === 'POST' && ['/v1/agent/session', '/v1/agent/round'].includes(url.pathname)"
  }
];
const ROUTE_DIFFERENCES = [
  {
    "item": "routeMachine",
    "before": "./lib/report-logs",
    "after": "../report-logs",
    "count": 1
  },
  {
    "item": "routeProjectTools",
    "before": "./lib/win-godot",
    "after": "../win-godot",
    "count": 1
  },
  {
    "item": "routeProjectTools",
    "before": "./lib/builtin-tools",
    "after": "../builtin-tools",
    "count": 1
  },
  {
    "item": "routeThreads",
    "before": "./native-inventory",
    "after": "../../native-inventory",
    "count": 1
  },
  {
    "item": "routeThreads",
    "before": "./lib/base-switch",
    "after": "../base-switch",
    "count": 2
  },
  {
    "item": "routeThreads",
    "before": "./lib/thread-round",
    "after": "../thread-round",
    "count": 1
  },
  {
    "item": "routeThreads",
    "before": "./lib/branch-rename",
    "after": "../branch-rename",
    "count": 1
  },
  {
    "item": "routeLeadInput",
    "before": "./lib/native/lead",
    "after": "../native/lead",
    "count": 1
  },
  {
    "item": "routeHubServices",
    "before": "./lib/native/build",
    "after": "../native/build",
    "count": 1
  },
  {
    "item": "routeAgentCards",
    "before": "./lib/native/build",
    "after": "../native/build",
    "count": 1
  }
];

ROUTE_DIFFERENCES.push({ item: 'admitAgentRequest', before: 'planningGitInput', after: 'context.planningGitInput', count: 2 });

function compareRoutes(data) {
  const failures = [];
  const baseHandle = data.baseItems.find(i => i.kind === 'method' && i.name === 'handle');
  const handles = data.resultItems.filter(i => i.kind === 'method' && i.name === 'handle');
  if (!baseHandle || handles.length !== 1) return ['handle machine/lib/service/routes.js: expected exactly one handle'];
  const handle = handles[0];
  if (handle.file !== 'machine/lib/service/routes.js') failures.push(`handle ${handle.file}: expected machine/lib/service/routes.js`);
  const baseTry = baseHandle.node.value.body.body.find(n => n.type === 'TryStatement');
  const resultTry = handle.node.value.body.body.find(n => n.type === 'TryStatement');
  if (!baseTry || !resultTry) return [...failures, `handle ${handle.file}: missing try`];
  const baseStatements = baseTry.block.body;
  const baseRefs = scopeReferences(data.baseUnit);
  const baseResolve = importResolver([data.baseUnit]), resultResolve = importResolver(data.resultUnits);
  const referenceCache = new Map();
  function statementBindings(unit, statement, method, refs, resolver) {
    const found = new Map();
    for (const ref of refs) {
      const id = ref.identifier;
      if (id.range[0] < statement.range[0] || id.range[1] > statement.range[1] || ['context', 'planningGitInput'].includes(id.name)) continue;
      const defs = ref.resolved?.defs || [];
      if (defs.some(d => d.name?.range[0] >= method.node.range[0] && d.name?.range[1] <= method.node.range[1])) continue;
      found.set(id.name, defs.length ? resolver(unit, { type: 'Identifier', name: id.name }) : `global:${id.name}`);
    }
    return found;
  }
  const anchors = ROUTE_GROUPS.map(group => {
    const test = parse(`if (${group.anchor}) {}`, 'route anchor').ast.body[0].test;
    return baseStatements.findIndex(statement => statement.test && !mismatch(clean(statement.test), clean(test)));
  });
  if (anchors.some((index, i) => index < 0 || (i && index <= anchors[i - 1]))) {
    failures.push('handle base: route anchor missing or out of order');
    return failures;
  }
  const routeLists = data.resultUnits.flatMap(unit => unit.ast.body.flatMap(n => n.type === 'VariableDeclaration' ? n.declarations.filter(d => d.id.name === 'ROUTES').map(d => ({ unit, node: d.init })) : []));
  let list = routeLists[0]?.node;
  if (list?.type === 'CallExpression' && list.callee?.object?.name === 'Object' && list.callee?.property?.name === 'freeze' && list.arguments.length === 1) list = list.arguments[0];
  if (routeLists.length !== 1 || list?.type !== 'ArrayExpression') failures.push('ROUTES machine/lib/service/routes.js: expected one literal route list');
  else {
    if (routeLists[0].unit.file !== 'machine/lib/service/routes.js') failures.push(`ROUTES ${routeLists[0].unit.file}: expected machine/lib/service/routes.js`);
    const actual = list.elements.map(n => n?.type === 'Literal' ? n.value : null);
    const diff = mismatch(ROUTE_GROUPS.map(g => g.name), actual);
    if (diff) failures.push(`ROUTES ${routeLists[0].unit.file}: node${diff}`);
  }
  for (let i = 0; i < ROUTE_GROUPS.length; i++) {
    const group = ROUTE_GROUPS[i];
    const entries = data.resultItems.filter(entry => entry.kind === 'method' && entry.name === group.name);
    if (entries.length !== 1) { failures.push(`${group.name} machine/lib/service/${group.file}: expected one method, got ${entries.length}`); continue; }
    const entry = entries[0], unit = data.resultUnits.find(u => u.file === entry.file);
    if (entry.file !== `machine/lib/service/${group.file}`) failures.push(`${group.name} ${entry.file}: expected machine/lib/service/${group.file}`);
    const statements = entry.node.value.body.body;
    const last = statements.at(-1);
    if (last?.type !== 'ReturnStatement' || last.argument?.name !== 'NOT_HANDLED') failures.push(`${group.name} ${entry.file}: missing final return NOT_HANDLED`);
    const rules = ROUTE_DIFFERENCES.filter(d => d.item === group.name && (!data.testOnly || data.baseUnit.source.includes(d.before)));
    const normalizedGroup = normalizeRules(unit, entry.node, rules);
    for (const rule of rules) {
      const count = normalizedGroup.counts.get(rule);
      if (count !== rule.count) failures.push(`${group.name} ${entry.file}: expected ${rule.count} occurrence(s) of ${JSON.stringify(rule.after)}, got ${count}`);
    }
    const actual = statements.filter(n => n.type === 'IfStatement');
    const extras = statements.filter(n => n.type !== 'IfStatement' && n !== last && !(n.type === 'VariableDeclaration' && n.declarations.every(d => d.id.type === 'ObjectPattern' && d.init?.name === 'context')));
    if (extras.length) failures.push(`${group.name} ${entry.file}: unexpected ${extras[0].type}`);
    const expected = baseStatements.slice(anchors[i], anchors[i + 1] ?? -1);
    if (actual.length !== expected.length) failures.push(`${group.name} ${entry.file}: expected ${expected.length} route statements, got ${actual.length}`);
    for (let j = 0; j < Math.min(actual.length, expected.length); j++) {
      if (!referenceCache.has(unit)) referenceCache.set(unit, scopeReferences(unit));
      const beforeBindings = statementBindings(data.baseUnit, expected[j], baseHandle, baseRefs, baseResolve);
      const afterBindings = statementBindings(unit, actual[j], entry, referenceCache.get(unit), resultResolve);
      for (const name of new Set([...beforeBindings.keys(), ...afterBindings.keys()])) {
        if (beforeBindings.get(name) !== afterBindings.get(name)) failures.push(`${group.name} ${entry.file}: route ${j + 1} import ${name} expected ${beforeBindings.get(name)} got ${afterBindings.get(name)}`);
      }
      const baseIndex = anchors[i] + j;
      const beforeStart = baseIndex ? baseStatements[baseIndex - 1].range[1] : baseTry.block.range[0] + 1;
      const localIndex = statements.indexOf(actual[j]);
      const afterStart = localIndex ? statements[localIndex - 1].range[1] : entry.node.value.body.range[0] + 1;
      const comments = (sourceUnit, from, to) => sourceUnit.ast.comments.filter(c => c.range[0] >= from && c.range[1] <= to).map(c => [c.type, c.value]);
      const attachedDiff = mismatch(comments(data.baseUnit, beforeStart, expected[j].range[1]), comments(unit, afterStart, actual[j].range[1]));
      if (attachedDiff) failures.push(`${group.name} ${entry.file}: route ${j + 1} attached comment${attachedDiff}`);
      const source = normalizeRules(unit, actual[j], rules).text;
      try {
        const a = parse(`async function route() { ${data.baseUnit.source.slice(...expected[j].range)} }`, 'base route').ast.body[0].body.body[0];
        const b = parse(`async function route() { ${source} }`, 'route').ast.body[0].body.body[0];
        const leftSource = data.baseUnit.source.slice(...expected[j].range);
        const tokenLeft = parse(`async function route() { ${leftSource} }`, 'base route');
        const tokenRight = parse(`async function route() { ${source} }`, 'route');
        const tokenDiff = mismatch(tokenLeft.ast.tokens.map(t => [t.type, t.value]), tokenRight.ast.tokens.map(t => [t.type, t.value]));
        if (tokenDiff) failures.push(`${group.name} ${entry.file}: route ${j + 1} token${tokenDiff}`);
        const commentDiff = mismatch(tokenLeft.ast.comments.map(c => [c.type, c.value]), tokenRight.ast.comments.map(c => [c.type, c.value]));
        if (commentDiff) failures.push(`${group.name} ${entry.file}: route ${j + 1} comment${commentDiff}`);
        const diff = mismatch(clean(a), clean(b));
        if (diff) failures.push(`${group.name} ${entry.file}: route ${j + 1} node${diff}`);
      } catch (error) { failures.push(`${group.name} ${entry.file}: route parse ${error.message}`); }
    }
  }
  const expectedLoop = parse('async function f() { for (const route of ROUTES) { const result = await this[route](context); if (result !== NOT_HANDLED) return result; } }', 'loop').ast.body[0].body.body[0];
  const loopDiff = mismatch(clean(expectedLoop), clean(resultTry.block.body[0]));
  if (resultTry.block.body.length !== 2 || loopDiff) failures.push(`handle ${handle.file}: route loop node${loopDiff || ' unexpected statement'}`);
  const beforeTry = baseHandle.node.value.body.body.slice(0, baseHandle.node.value.body.body.indexOf(baseTry));
  const afterTry = handle.node.value.body.body.slice(0, handle.node.value.body.body.indexOf(resultTry));
  for (let j = 0; j < 2; j++) {
    const diff = mismatch(clean(beforeTry[j]), clean(afterTry[j]));
    if (diff) failures.push(`handle ${handle.file}: URL setup node${diff}`);
  }
  const context = afterTry.flatMap(n => n.type === 'VariableDeclaration' ? n.declarations : []).find(d => d.id.name === 'context');
  const expectedKeys = ['request', 'response', 'url', 'pathBits', 'planningGitInput'];
  const keys = context?.init?.type === 'ObjectExpression' ? context.init.properties.map(p => p.type === 'Property' && !p.computed && p.kind === 'init' && p.value?.type === 'Identifier' && (p.value.name === p.key.name || (p.key.name === 'planningGitInput' && p.value.name === 'undefined')) ? p.key.name : null) : [];
  const contextDiff = mismatch(expectedKeys, keys);
  if (contextDiff) failures.push(`handle ${handle.file}: context node${contextDiff}`);
  if (afterTry.slice(2).some(n => n.type !== 'VariableDeclaration' || n.declarations.some(d => !['context', 'planningGitInput'].includes(d.id.name)))) failures.push(`handle ${handle.file}: unexpected setup statement`);
  if (handle.node.value.body.body.at(-1) !== resultTry) failures.push(`handle ${handle.file}: unexpected statement after try`);
  const expectedThrow = baseStatements.at(-1), actualThrow = resultTry.block.body.at(-1);
  const throwDiff = mismatch(clean(expectedThrow), clean(actualThrow));
  if (throwDiff) failures.push(`handle ${handle.file}: final throw node${throwDiff}`);
  const handleUnit = data.resultUnits.find(u => u.file === handle.file);
  for (const [label, left, right] of [['throw', expectedThrow, actualThrow], ['catch', baseTry.handler, resultTry.handler]]) {
    if (!left || !right) continue;
    const comments = (u, n) => u.ast.comments.filter(c => c.range[0] >= n.range[0] && c.range[1] <= n.range[1]).map(c => [c.type, c.value]);
    const diff = mismatch(comments(data.baseUnit, left), comments(handleUnit, right));
    if (diff) failures.push(`handle ${handle.file}: ${label} comment${diff}`);
  }
  const catchDiff = mismatch(clean(baseTry.handler), clean(resultTry.handler));
  if (catchDiff) failures.push(`handle ${handle.file}: catch node${catchDiff}`);
  return failures;
}
module.exports.compareRoutes = compareRoutes;

function scopeReferences(unit) {
  const scope = require(path.join(process.env.WHEELCHAIR_LINT_MODULES, 'eslint-scope'));
  const analysis = scope.analyze(unit.ast, { ecmaVersion: 2022, sourceType: 'script', nodejsScope: true });
  return analysis.scopes.flatMap(s => s.references).sort((a, b) => a.identifier.range[0] - b.identifier.range[0]);
}

function requiredModule(unit, node) {
  if (node?.type !== 'CallExpression' || node.callee.type !== 'Identifier' || node.callee.name !== 'require' || node.arguments.length !== 1 || typeof node.arguments[0].value !== 'string') return null;
  const name = node.arguments[0].value;
  if (!name.startsWith('.')) return name;
  return path.posix.normalize(path.posix.join(path.posix.dirname(unit.file), name)).replace(/\.js$/, '');
}

function exportExpression(unit, name) {
  for (const statement of unit.ast.body) {
    const e = statement.type === 'ExpressionStatement' && statement.expression;
    if (!e || e.type !== 'AssignmentExpression' || e.operator !== '=') continue;
    const left = e.left;
    if (left.type !== 'MemberExpression' || left.computed) continue;
    if (left.object.type === 'Identifier' && left.object.name === 'module' && left.property.name === 'exports') {
      if (name === '*') return e.right;
      if (e.right.type === 'ObjectExpression') return e.right.properties.find(p => !p.computed && (p.key.name ?? p.key.value) === name)?.value;
    }
    if (left.object.type === 'Identifier' && left.object.name === 'exports' && left.property.name === name) return e.right;
    if (left.object.type === 'MemberExpression' && left.object.object.name === 'module' && left.object.property.name === 'exports' && left.property.name === name) return e.right;
  }
  return null;
}

function importResolver(units) {
  const files = new Map(units.map(unit => [unit.file.replace(/\.js$/, ''), unit]));
  const itemTables = new Map(units.map(unit => [unit, new Map(items(unit).filter(i => i.kind !== 'method').map(i => [i.name, i]))]));
  function resolve(unit, node, property = '*', seen = new Set()) {
    const moduleName = requiredModule(unit, node);
    if (moduleName) {
      const target = files.get(moduleName);
      if (!target) return `module:${moduleName}#${property}`;
      const key = `${moduleName}#${property}`;
      if (seen.has(key)) return `cycle:${key}`;
      const expression = exportExpression(target, property);
      if (!expression) return `missing-export:${key}`;
      return resolve(target, expression, '*', new Set([...seen, key]));
    }
    if (node?.type === 'MemberExpression' && !node.computed) return resolve(unit, node.object, node.property.name, seen);
    if (node?.type === 'ClassExpression') return `class:${unit.file}:${node.id?.name || '<anonymous>'}`;
    if (node?.type !== 'Identifier') return `unresolved:${unit.file}:${node?.type || 'missing'}`;
    const item = itemTables.get(unit).get(node.name);
    if (item && node.name === 'NOT_HANDLED' && unit.file === 'machine/lib/service/http.js') return 'sentinel:machine/lib/service/http';
    if (item && expectedFile(item)) return `item:${node.name}`;
    for (const statement of unit.ast.body) {
      if (statement.type === 'ClassDeclaration' && statement.id?.name === node.name) return `class:${unit.file}:${node.name}`;
      if (statement.type !== 'VariableDeclaration') continue;
      for (const declaration of statement.declarations) {
        if (declaration.id.type === 'Identifier' && declaration.id.name === node.name) return resolve(unit, declaration.init, property, seen);
        if (declaration.id.type === 'ObjectPattern') {
          const p = declaration.id.properties.find(x => x.value?.name === node.name);
          if (p) return resolve(unit, declaration.init, p.key.name ?? p.key.value, seen);
        }
      }
    }
    return `unresolved:${unit.file}:${node.name}`;
  }
  return resolve;
}

function compareImports(data) {
  const failures = [], resolveBase = importResolver([data.baseUnit]), resolveResult = importResolver(data.resultUnits);
  const refs = new Map([data.baseUnit, ...data.resultUnits].map(u => [u, scopeReferences(u)]));
  function free(unit, entry, resolver, ignoredRanges = []) {
    const answer = new Map();
    for (const ref of refs.get(unit)) {
      const id = ref.identifier;
      if (id.range[0] < entry.node.range[0] || id.range[1] > entry.node.range[1]) continue;
      if (ignoredRanges.some(range => id.range[0] >= range[0] && id.range[1] <= range[1] && ['__dirname', 'ROOT'].includes(id.name))) continue;
      const definitions = ref.resolved?.defs || [];
      if (definitions.some(d => d.name?.range[0] >= entry.node.range[0] && d.name?.range[1] <= entry.node.range[1])) continue;
      if (['MachineService', 'SpoolMethods'].includes(id.name) && ['checkPrompt', 'hook'].includes(entry.name)) continue;
      const value = definitions.length ? resolver(unit, { type: 'Identifier', name: id.name }) : `global:${id.name}`;
      answer.set(id.name, value);
    }
    return answer;
  }
  for (const base of data.baseItems.filter(i => i.name !== 'handle' && expectedFile(i))) {
    const matches = data.resultItems.filter(i => i.name === base.name && i.kind === base.kind);
    if (matches.length !== 1) continue;
    const result = matches[0], unit = data.resultUnits.find(u => u.file === result.file);
    const rule = DIFFERENCES.find(d => d.item === base.name && d.before.startsWith('path.join(__dirname'));
    const ranges = (node, expression) => {
      const expected = clean(parse(`(${expression})`, 'script path').ast.body[0].expression), found = [];
      walk(node, candidate => { if (!mismatch(expected, clean(candidate))) found.push(candidate.range); });
      return found;
    };
    const leftRanges = rule ? ranges(base.node, rule.before) : [];
    const rightRanges = rule ? ranges(result.node, rule.after) : [];
    const allowed = rule && leftRanges.length === rule.count && rightRanges.length === rule.count;
    if (allowed && resolveResult(unit, { type: 'Identifier', name: 'ROOT' }) !== 'item:ROOT') failures.push(`${base.name} ${result.file}: ROOT must resolve to constants.js`);
    const before = free(data.baseUnit, base, resolveBase, allowed ? leftRanges : []), after = free(unit, result, resolveResult, allowed ? rightRanges : []);
    for (const name of new Set([...before.keys(), ...after.keys()])) {
      if (before.get(name) !== after.get(name)) failures.push(`${base.name} ${result.file}: import ${name} expected ${before.get(name)} got ${after.get(name)}`);
    }
  }
  return failures;
}
module.exports.compareImports = compareImports;

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (node.type) visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (['range', 'loc', 'tokens', 'comments'].includes(key)) continue;
    if (Array.isArray(value)) value.forEach(child => walk(child, visit));
    else if (value && typeof value === 'object') walk(value, visit);
  }
}

function refusals(data) {
  const failures = [];
  const methodFiles = new Set([...Object.values(METHOD_FILES), ...ROUTE_GROUPS.map(g => g.file)]);
  for (const unit of data.resultUnits) {
    if (!methodFiles.has(path.posix.basename(unit.file)) || !unit.file.startsWith('machine/lib/service/')) continue;
    const classes = [];
    for (const n of unit.ast.body) {
      if (n.type === 'ClassDeclaration') classes.push(n);
      if (n.type === 'VariableDeclaration') classes.push(...n.declarations.map(d => d.init).filter(d => d?.type === 'ClassExpression'));
      if (n.type === 'ExpressionStatement' && n.expression.type === 'AssignmentExpression' && n.expression.right.type === 'ClassExpression') classes.push(n.expression.right);
    }
    if (classes.length !== 1) failures.push(`class ${unit.file}: expected one method class, got ${classes.length}`);
    for (const declaration of unit.ast.body.filter(n => n.type === 'VariableDeclaration' && n.kind === 'let')) failures.push(`module ${unit.file}: forbidden top-level let at line ${declaration.loc.start.line}`);
    for (const cls of classes) {
      for (const member of cls.body.body) {
        if (member.type !== 'MethodDefinition' || member.static || member.kind !== 'method') failures.push(`${member.key?.name || member.type} ${unit.file}: forbidden ${member.static ? 'static member' : member.kind || member.type}`);
      }
      walk(cls, node => {
        if (['Super', 'PrivateIdentifier', 'StaticBlock', 'PropertyDefinition'].includes(node.type) || (node.type === 'MetaProperty' && node.meta.name === 'new' && node.property.name === 'target')) failures.push(`class ${unit.file}: forbidden ${node.type} at line ${node.loc.start.line}`);
      });
    }
  }
  return failures;
}

function loadCheck(data, root) {
  const names = data.baseItems.filter(i => i.kind === 'method' && !['handle', 'constructor'].includes(i.name)).map(i => i.name).concat('handle', ROUTE_GROUPS.map(g => g.name)).sort();
  const child = `
const fs = require('node:fs'), net = require('node:net'), cp = require('node:child_process');
const deny = () => { throw Error('side effect refused during comparison'); };
for (const k of ['writeFile','writeFileSync','appendFile','appendFileSync','mkdir','mkdirSync','rm','rmSync','unlink','unlinkSync','rename','renameSync','createWriteStream','write','writeSync','truncate','truncateSync','copyFile','copyFileSync','symlink','symlinkSync','link','linkSync','chmod','chmodSync','chown','chownSync']) fs[k] = deny;
for (const k of ['writeFile','appendFile','mkdir','rm','unlink','rename','truncate','copyFile','symlink','link','chmod','chown']) if (fs.promises[k]) fs.promises[k] = deny;
const writing = flags => typeof flags === 'string' ? /[wa+]/.test(flags) : !!(flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND));
for (const key of ['open', 'openSync']) { const original = fs[key]; fs[key] = function(file, flags, ...args) { if (writing(flags)) return deny(); return original.call(this, file, flags, ...args); }; }
const originalOpen = fs.promises.open; fs.promises.open = function(file, flags, ...args) { if (writing(flags)) return deny(); return originalOpen.call(this, file, flags, ...args); };
net.Server.prototype.listen = deny; net.Socket.prototype.connect = deny; net.connect = deny; net.createConnection = deny;
for (const k of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']) cp[k] = deny;
try {
 const service = require(process.argv[1]);
 const types = Object.fromEntries(Object.keys(service).sort().map(k => [k, typeof service[k]]));
 const proto = service.MachineService.prototype;
 const exportedInstaller = require(process.argv[3]);
 const install = typeof exportedInstaller === 'function' ? exportedInstaller : exportedInstaller.installMethods;
 const installerFailures = [];
 const reject = (label, Base, Methods, duplicate = false) => {
   try { install(Base, [Methods]); installerFailures.push(label + ' was accepted'); }
   catch (e) { if (duplicate && (!String(e.message).includes('Duplicate') || !String(e.message).includes('clash'))) installerFailures.push('duplicate error omits class or method'); }
 };
 class Base { clash() {} }
 class Duplicate { clash() {} }
 class Accessor { get bad() { return 1; } }
 class StaticMethod { static bad() {} }
 class StaticField { static bad = 1; }
 class StaticLength { static length() {} }
 class StaticName { static name() {} }
 class NonFunction {}
 Object.defineProperty(NonFunction.prototype, 'bad', { value: 1 });
 reject('duplicate', Base, Duplicate, true);
 reject('accessor', class {}, Accessor);
 reject('static method', class {}, StaticMethod);
 reject('static field', class {}, StaticField);
 reject('static length', class {}, StaticLength);
 reject('static name', class {}, StaticName);
 reject('non-function', class {}, NonFunction);
 const names = Reflect.ownKeys(proto).filter(k => k !== 'constructor').sort();
 const spool = process.argv[2] ? require(process.argv[2]) : null;
 const spoolClasses = spool ? (typeof spool === 'function' ? [spool] : Object.values(spool).filter(v => typeof v === 'function')) : [];
 const spoolIdentity = !spool || spoolClasses.some(cls => cls.prototype?.emitEvent === proto.emitEvent);
 const invalid = names.filter(k => { const d = Object.getOwnPropertyDescriptor(proto, k); return typeof k !== 'string' || typeof d.value !== 'function' || d.enumerable || !d.writable || !d.configurable; });
 process.stdout.write(JSON.stringify({ types, names, invalid, spoolIdentity, installerFailures }));
} catch (e) { process.stderr.write(String(e.stack || e)); process.exitCode = 1; }
`;
  const result = require('node:child_process').spawnSync(process.execPath, ['-e', child, path.join(root, 'machine/service.js'), data.baseItems.some(i => i.kind === 'method' && i.name === 'emitEvent') ? path.join(root, 'machine/lib/service/spool.js') : '', path.join(root, 'machine/lib/service/install.js')], { encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024, env: { ...process.env, HOME: '/nonexistent/wheelchair-compare', XDG_STATE_HOME: '/nonexistent/wheelchair-compare', NODE_OPTIONS: '' } });
  if (result.status !== 0) return [`load machine/service.js: ${String(result.stderr || result.error || `exit ${result.status}`).split('\n')[0]}`];
  try {
    const loaded = JSON.parse(result.stdout), failures = [];
    const methodDiff = mismatch(names, loaded.names);
    if (methodDiff) failures.push(`prototype machine/service.js: method node${methodDiff}`);
    const typeDiff = mismatch({ MachineService: 'function', command: 'function', commandAsync: 'function', DEFAULT_STATE: 'string', normalizeGithubOrigin: 'function' }, loaded.types);
    if (typeDiff) failures.push(`exports machine/service.js: node${typeDiff}`);
    for (const failure of loaded.installerFailures) failures.push(`installMethods machine/lib/service/install.js: ${failure}`);
    if (!loaded.spoolIdentity) failures.push('emitEvent machine/lib/service/spool.js: installed method differs from class prototype');
    if (loaded.invalid.length) failures.push(`prototype machine/service.js: invalid descriptor ${loaded.invalid[0]}`);
    return failures;
  } catch (error) { return [`load machine/service.js: invalid child output ${error.message}`]; }
}
module.exports.refusals = refusals;
module.exports.loadCheck = loadCheck;

function moduleShape(data) {
  const failures = [], allowed = new Set(data.baseItems.map(i => i.name).concat(['NOT_HANDLED', 'ROUTES']));
  for (const unit of data.resultUnits) {
    if (unit.file === 'machine/lib/service/install.js') continue;
    if (unit.ast.body[0]?.directive !== 'use strict') failures.push(`module ${unit.file}: missing use strict`);
    const classFile = unit.file === 'machine/service.js' || new Set([...Object.values(METHOD_FILES), ...ROUTE_GROUPS.map(g => g.file)]).has(path.posix.basename(unit.file));
    const attached = new Set(items(unit).flatMap(entry => entry.commentRanges));
    const firstContent = unit.ast.body.find(n => !(n.type === 'ExpressionStatement' && n.directive) && !(n.type === 'VariableDeclaration' && n.declarations.every(d => requiredModule(unit, d.init))));
    const headerEnd = firstContent?.range[0] ?? unit.source.length;
    for (const comment of unit.ast.comments) {
      if (comment.range[1] <= headerEnd || attached.has(comment.range.join(':'))) continue;
      failures.push(`module ${unit.file}: unattached comment at line ${comment.loc.start.line}`);
    }
    for (const n of unit.ast.body.slice(1)) {
      if (n.type === 'ClassDeclaration' && classFile && (unit.file !== 'machine/service.js' || n.id?.name === 'MachineService')) continue;
      if (n.type === 'FunctionDeclaration' && allowed.has(n.id.name)) continue;
      if (n.type === 'VariableDeclaration' && n.kind === 'const' && n.declarations.every(d => (classFile && d.init?.type === 'ClassExpression') || requiredModule(unit, d.init) || (d.id.type === 'Identifier' && allowed.has(d.id.name) && (d.id.name !== 'NOT_HANDLED' || unit.file === 'machine/lib/service/http.js') && (d.id.name !== 'ROUTES' || unit.file === 'machine/lib/service/routes.js')))) continue;
      if (n.type === 'ExpressionStatement' && n.expression.type === 'AssignmentExpression') {
        const left = n.expression.left;
        if ((unit.source.slice(...left.range).startsWith('module.exports') || unit.source.slice(...left.range).startsWith('exports.')) && (classFile || n.expression.right.type !== 'ClassExpression')) continue;
      }
      if (unit.file === 'machine/service.js' && n.type === 'ExpressionStatement' && n.expression.type === 'CallExpression' && n.expression.callee.name === 'installMethods') continue;
      if (unit.file === 'machine/service.js' && n.type === 'IfStatement' && n.test.type === 'BinaryExpression' && n.test.left?.object?.name === 'require' && n.test.left?.property?.name === 'main' && n.test.right?.name === 'module') continue;
      failures.push(`module ${unit.file}: unexpected top-level ${n.type} at line ${n.loc.start.line}`);
    }
  }
  return failures;
}

function checkSentinel(data) {
  const failures = [], unit = data.resultUnits.find(u => u.file === 'machine/lib/service/http.js');
  const declarations = unit?.ast.body.flatMap(n => n.type === 'VariableDeclaration' ? n.declarations : []).filter(d => d.id.name === 'NOT_HANDLED') || [];
  const init = declarations[0]?.init;
  if (declarations.length !== 1 || init?.type !== 'CallExpression' || init.callee?.name !== 'Symbol') failures.push('NOT_HANDLED machine/lib/service/http.js: expected one Symbol');
  const resolve = importResolver(data.resultUnits);
  for (const entry of data.resultItems.filter(i => i.name === 'handle' || ROUTE_GROUPS.some(g => g.name === i.name))) {
    const owner = data.resultUnits.find(u => u.file === entry.file);
    const refs = scopeReferences(owner).filter(r => r.identifier.name === 'NOT_HANDLED' && r.identifier.range[0] >= entry.node.range[0] && r.identifier.range[1] <= entry.node.range[1]);
    if (refs.length !== 1 || refs.some(r => !r.resolved || r.resolved.defs.some(d => d.name?.range[0] >= entry.node.range[0] && d.name?.range[1] <= entry.node.range[1])) || resolve(owner, { type: 'Identifier', name: 'NOT_HANDLED' }) !== 'sentinel:machine/lib/service/http') failures.push(`${entry.name} ${entry.file}: NOT_HANDLED does not resolve to the shared symbol`);
  }
  return failures;
}

function checkEntrypoint(data) {
  const failures = [], base = data.baseUnit, unit = data.resultUnits.find(u => u.file === 'machine/service.js');
  if (!unit) return failures;
  if (base.source.startsWith('#!') && base.source.split('\n')[0] !== unit.source.split('\n')[0]) failures.push('entrypoint machine/service.js: shebang differs');
  const main = u => u.ast.body.find(n => n.type === 'IfStatement' && n.test.type === 'BinaryExpression' && n.test.left?.object?.name === 'require' && n.test.left?.property?.name === 'main' && n.test.right?.name === 'module');
  const originalMain = main(base), resultMain = main(unit);
  const mainDiff = mismatch(clean(originalMain), clean(resultMain));
  if (mainDiff) failures.push(`entrypoint machine/service.js: require.main node${mainDiff}`);
  const resolver = importResolver(data.resultUnits);
  const expected = { MachineService: 'class:machine/service.js:MachineService', command: 'item:command', commandAsync: 'item:commandAsync', DEFAULT_STATE: 'item:DEFAULT_STATE', normalizeGithubOrigin: 'item:normalizeGithubOrigin' };
  for (const [name, target] of Object.entries(expected)) {
    const actual = resolver(unit, exportExpression(unit, name));
    if (actual !== target) failures.push(`exports machine/service.js: ${name} expected ${target} got ${actual}`);
  }
  const installer = unit.ast.body.flatMap(n => n.type === 'VariableDeclaration' ? n.declarations : []).find(d => d.id.name === 'installMethods' || (d.id.type === 'ObjectPattern' && d.id.properties.some(p => p.value?.name === 'installMethods')));
  if (!installer || requiredModule(unit, installer.init) !== 'machine/lib/service/install') failures.push('installMethods machine/service.js: expected eager import of machine/lib/service/install');
  const calls = unit.ast.body.filter(n => n.type === 'ExpressionStatement' && n.expression.type === 'CallExpression' && n.expression.callee.name === 'installMethods');
  if (calls.length !== 1) return [...failures, `installMethods machine/service.js: expected one installation call, got ${calls.length}`];
  const args = calls[0].expression.arguments;
  if (args.length !== 2 || args[0].name !== 'MachineService' || args[1].type !== 'ArrayExpression') return [...failures, 'installMethods machine/service.js: expected MachineService and an explicit array'];
  const expectedFiles = new Set([...data.baseItems.filter(i => i.kind === 'method' && !['constructor', 'listen', 'handle'].includes(i.name)).map(i => METHOD_FILES[i.name]), ...ROUTE_GROUPS.map(g => g.file)]);
  expectedFiles.delete(undefined);
  const resolved = args[1].elements.map(n => resolver(unit, n));
  const expectedPaths = [...expectedFiles].map(f => `machine/lib/service/${f}`).sort();
  const actualPaths = resolved.map(s => s.startsWith('class:') ? s.slice(6, s.lastIndexOf(':')) : s).sort();
  const diff = mismatch(expectedPaths, actualPaths);
  if (diff) failures.push(`installMethods machine/service.js: class list node${diff}`);
  return failures;
}

function checkSpoolIdentity(data) {
  const failures = [], resolve = importResolver(data.resultUnits);
  for (const entry of data.resultItems.filter(i => ['checkPrompt', 'hook'].includes(i.name))) {
    const unit = data.resultUnits.find(u => u.file === entry.file);
    const result = resolve(unit, { type: 'Identifier', name: 'SpoolMethods' });
    if (!result.startsWith('class:machine/lib/service/spool.js:')) failures.push(`${entry.name} ${entry.file}: SpoolMethods must resolve to the class from spool.js, got ${result}`);
  }
  return failures;
}

function check(root, data) {
  return [...(data.errors || []), ...compareItems(data), ...compareRoutes(data), ...compareImports(data), ...refusals(data), ...moduleShape(data), ...checkSentinel(data), ...checkEntrypoint(data), ...checkSpoolIdentity(data), ...loadCheck(data, root)];
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2), options = {};
    for (let i = 0; i < args.length; i++) {
      if (!['--base', '--root', '--test-base-source'].includes(args[i]) || !args[i + 1]) throw Error(`invalid argument ${args[i]}`);
      options[args[i]] = args[++i];
    }
    if ((!options['--base']) === (!options['--test-base-source'])) throw Error('provide exactly one of --base or --test-base-source');
    parser();
    const root = path.resolve(options['--root'] || path.join(__dirname, '../../..'));
    let data;
    if (options['--test-base-source']) {
      const baseUnit = parse(fs.readFileSync(options['--test-base-source'], 'utf8'), 'machine/service.js');
      data = loadResult(root, baseUnit, true);
    } else data = load(options['--base'], root);
    const failures = check(root, data);
    if (failures.length) { for (const failure of failures) console.log(failure.replace(/\s*\n\s*/g, ' ')); process.exitCode = 1; }
    else console.log('service comparison passed');
  } catch (error) {
    console.error(`comparison setup: ${String(error.message).replace(/\s*\n\s*/g, ' ')}`);
    process.exitCode = 2;
  }
}

module.exports.ROUTE_GROUPS = ROUTE_GROUPS;

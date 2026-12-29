// Used once for the sessions split; viewer/AGENTS.md says where things live now.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { isDeepStrictEqual } = require('node:util');
const MODULES = process.env.WHEELCHAIR_LINT_MODULES || path.join(__dirname, '../../../viewer/node_modules');
const espree = require(path.join(MODULES, 'espree'));

const FILES = [
  ["session-lookup.js", "Find an agent in a thread by name", ["session"]],
  ["turns.js", "Begin and end a turn, and record its steps and thinking", ["KINDS", "counts", "running", "trimSteps", "thinkingSince", "countThinking", "beginTurn", "closeSteps", "closePrivateSpan", "noteVisibility", "privateStep", "endTurn", "activityEvent"]],
  ["applied-trace.js", "Log when an event was applied", ["UUID_RE", "defaultTraceLogger", "traceLoggerFor", "isConsistentTiming", "emitAppliedTrace"]],
  ["quota-pools.js", "Tell which quota pool a start uses", ["validPool", "splitStart", "splitProvider"]],
  ["follow-up-prompts.js", "Text of automatic follow-ups, and which waiting messages are pinned", ["REFUSAL_RECOVERY_SOURCE", "EMPTY_TURN_RECOVERY_SOURCE", "REFUSAL_CONTEXT_TOOLS", "emptyTurnFollowUpText", "refusalFollowUpText", "isRealQueuedInput", "isPinnedQueueEntry", "dropUnpinnedRefusalFollowUps", "isUnresolvedPinnedEntry"]],
  ["public-view.js", "What the browser may see of an agent and its waiting messages", ["isPublicEntry", "refusedBeforeTypingWrite", "publicQueueEntry", "publicQueues", "publicSession"]],
  ["tool-status.js", "Record project tool problems and their card", ["PROJECT_TOOLS_TITLE", "projectToolProblems", "applyProjectTools", "refreshProjectTools"]],
  ["placement.js", "Choose the provider, account, model and effort", ["SESSION_ROLES", "resolveModel", "resolveScout", "checkEffort", "helperEligible", "HELPER_PROVIDER_ERROR", "checkWorkerTier", "choosePlacement", "replacementPlacement", "preparePlacement"]],
  ["start-request.js", "Build a start and send it to the machine", ["newSessionName", "START_TIMEOUT_MS", "assertLaunchQuota", "recordStartFailure", "invalidateNativeProgram", "startOnMachine", "UNANSWERED", "baseField", "sessionProject", "buildStartBody", "checkedBuildStart", "provisionBuild"]],
  ["start-checks.js", "Rules for who may start what, and how a waiting start is recorded", ["ALLOWED_START", "adoptLeadReceipt", "hasChosenBase", "hasUnansweredBuild", "isBuildChild", "assertBuildStarter", "standaloneBuild", "WAIT_FIELDS", "setWaitDetail", "clearWait", "projectLeadStart", "pendingNativeRole", "applyProjectLeadCapabilities", "comparisonPlan", "assertWorkerTask", "bindComparisonChild", "restoreLeadSelection"]],
  ["start-split.js", "Starts that draw on a split quota", ["SPLIT_TUPLE", "dispatchAttempt", "frozenTuple", "splitPlacement", "retireSplitStart", "splitTargetGate", "admittedSplitReceipt", "holdSplitStart", "heldSplitStart"]],
  ["start-resume.js", "Resume a start the machine never answered", ["resumeSplitStart", "resumeUnanswered", "adoptUnanswered"]],
  ["start.js", "Start an agent", ["startSession", "startSessionAttempt", "finishStart"]],
  ["waiting-starts.js", "Retry starts that are waiting", ["awaitingWaitingReceipt", "retryWaiting"]],
  ["readiness.js", "Decide that an agent is ready or idle", ["markIdleIfFresh", "recoverRosterReady", "hasUntrackedStartupTurn", "matchesStartupCompletion"]],
  ["queue.js", "Add, take back and restore waiting messages", ["restoreUnresolvedEntriesToOriginals", "refreshRestartContextEntry", "enqueue", "isTakeBackableUserEntry", "takeBack", "migrateSettledEndedLeadQueues"]],
  ["reports.js", "Pass a helper's report to whoever started it", ["deliverReport", "settleMatchedReport"]],
  ["delivery-gates.js", "Decide whether a message may be sent now", ["COMPACT_HOLD_TIMEOUT_MS", "isCodexSession", "isManagedTurnEligibleSession", "needsRestartEndEvidence", "isCompacting", "held", "isLegacyAmbiguousHead", "deliveryBlockReason", "canDeliver", "isValidGeneration", "filterDeliveryHead", "hasSuccessionWork"]],
  ["usage-holds.js", "Hold messages at a usage limit and release them", ["hasNativeUsageHold", "restoreNativeUsageDeadline", "LIMIT_ROOM_MS", "limitRoomAsked", "limitRoomDue", "checkNativeUsageHold", "settleExpiredLimit", "releaseLimits"]],
  ["deliver.js", "Send the next waiting message", ["deliver"]],
  ["deliver-legacy.js", "Sends without a saved receipt", ["isDefiniteLegacyPreEffectError", "performLegacySubmit", "applyLegacyResult", "applyFirstDeliveryEffects", "recordDelivery"]],
  ["deliver-enrolled.js", "Sends with a saved receipt", ["publishSubmission", "enrolledAccountLimit", "deliverEnrolled", "applyEnrolledResult", "deliverInitialization"]],
  ["delivery-wakes.js", "Run sends outside the thread lock and wake waiting messages", ["splitStates", "MAX_ORDINARY_WAKES", "splitState", "splitFence", "runSplitJob", "selectTurnInput", "collectTurnInput", "wakeOrdinary", "isFollowUpdateDispatching", "releaseTransferred"]],
  ["send-now.js", "Send now, and moving a message to the front", ["requestSendNow", "sendNow", "prioritize"]],
  ["manual-retry.js", "Retry a message or agent check when the user asks", ["retryHeadIdentity", "retryOrdinaryHead", "retryRosterReadiness"]],
  ["queue-retries.js", "Retry waiting messages on a timer", ["canRecover", "recoverManagedTurn", "needsQueueRetry", "queueRetrySlots", "MAX_QUEUE_RETRY_SLOTS", "retryQueues"]],
  ["message-watch.js", "Check that a sent message really started a turn", ["activeWatchCalls", "watchedRoute", "messageStartCapability", "watchPolicy", "releaseWatchBusy", "tickMessageStart", "startWatchedDelivery"]],
  ["switching.js", "Move an agent to another account", ["CARRY_ON", "restoreSwitchLimit", "rollbackOrdinarySwitch", "requestSwitch", "tryDeferredAutoSwitch"]],
  ["verifier-recovery.js", "Open, settle and recover verification rounds", ["verificationOpen", "applyOmissionReceipt", "confirmSlot2Stopped", "deliverComparisonOmission", "verificationOmit", "recoveryForStart", "prepareRecovery", "exactRecoveryReceipt", "dispatchRecovery", "applyStagedRecovery", "settleRecovery", "replayRecoveryStarts", "verificationSettle", "comparisonAttemptsToClose", "closeComparisonAttempts", "retryVerifierRegistrations", "retryComparisonOmissions"]],
  ["agent-requests.js", "Requests agents make about other agents", ["sessionRequest", "replacedWorker"]],
  ["stop.js", "Stop an agent and tell its starter", ["legacyStopNeedsProof", "exactStopped", "confirmOriginalStopped", "stopManagedSession", "stopHelperWithRoster", "finishManagedStop", "notifyEnded", "cancelPostVerifySessions", "needsPostVerifyCancel", "stopSession"]],
  ["work-reads.js", "Read a thread for background work", ["readThreadForWork", "readSnapshotForWork", "retirementFenced"]],
  ["roster-poll.js", "Notice agents that ended", ["liveNames", "rosterWork", "MAX_ROSTER_SLOTS", "pollDead"]],
  ["reconcile.js", "Restore threads after an app restart", ["reconcileLeadThread", "reconcileStartup"]],
  ["event.js", "Run the steps for one agent event", ["event"]],
  ["event-continue.js", "The signal to go on to the next step", []],
  ["event-intake.js", "Load, check and classify an event", []],
  ["event-limits.js", "Readings and usage limits", []],
  ["event-turns.js", "Failed, ready and ended turns", ["launchDiffers"]],
  ["event-finish.js", "Prompts, bookkeeping, save and deliver", ["requestCompact"]],
];
const FRONT = 'viewer/app/sessions.js';
const DIR = 'viewer/app/sessions';
const OWNER = new Map(FILES.flatMap(([file, , names]) => names.map(name => [name, file])));

function parse(source, file) {
  return { source, file, ast: espree.parse(source, { ecmaVersion: 'latest', sourceType: 'script', range: true, loc: true, comment: true, tokens: true }) };
}

function clean(value, unit) {
  if (Array.isArray(value)) return value.map(item => clean(item, unit));
  if (!value || typeof value !== 'object') return value;
  if (value.type === 'CallExpression' && value.callee?.name === 'require' && value.arguments.length === 1 && typeof value.arguments[0].value === 'string' && value.arguments[0].value.startsWith('.')) {
    const relative = path.normalize(path.join(path.dirname(unit.file), value.arguments[0].value));
    const repository = path.join(__dirname, '../../..');
    let target = relative;
    try { target = path.relative(repository, require.resolve(path.resolve(repository, relative))); } catch { target = `unresolved:${unit.file}:${relative}`; }
    const quote = value.arguments[0].raw?.[0] || "'";
    const copy = { ...value, arguments: [{ ...value.arguments[0], value: target, raw: `${quote}${target}${quote}` }] };
    return cleanObject(copy, unit);
  }
  return cleanObject(value, unit);
}

function cleanObject(value, unit) {
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !['range', 'loc', 'start', 'end', 'tokens', 'comments'].includes(key))
    .map(([key, child]) => [key, clean(child, unit)]));
}

const declarationCache = new WeakMap();
function declarations(unit) {
  if (declarationCache.has(unit)) return declarationCache.get(unit);
  const result = [];
  let previous = 0;
  for (const node of unit.ast.body) {
    const entries = node.type === 'FunctionDeclaration' ? [[node.id.name, node]] : node.type === 'VariableDeclaration' ? node.declarations.filter(d => d.id.type === 'Identifier').map(d => [d.id.name, d]) : [];
    for (const [name, declaration] of entries) {
      const comments = unit.ast.comments.filter(c => (c.range[0] >= previous && c.range[1] <= node.range[0]) || (c.range[0] >= declaration.range[0] && c.range[1] <= declaration.range[1])).map(c => [c.type, c.value, unit.ast.tokens.filter(t => t.range[0] >= declaration.range[0] && t.range[1] <= c.range[0]).length]);
      result.push({ name, node: declaration, kind: node.kind || 'function', comments, unit });
    }
    previous = node.range[1];
  }
  declarationCache.set(unit, result);
  return result;
}

function checkFiles(root, errors) {
  const folder = path.join(root, DIR);
  let actual = [];
  try { actual = fs.readdirSync(folder).sort(); } catch (error) { errors.push(`${DIR}: file set: ${error.message}`); }
  const expected = FILES.map(row => row[0]).sort();
  for (const name of expected.filter(name => !actual.includes(name))) errors.push(`${DIR}/${name}: file set: missing`);
  for (const name of actual.filter(name => !expected.includes(name))) errors.push(`${DIR}/${name}: file set: unexpected`);
  return actual.filter(name => expected.includes(name));
}

function readUnits(root, files, errors) {
  const units = [];
  for (const file of [FRONT, ...files.map(name => `${DIR}/${name}`)]) {
    try { units.push(parse(fs.readFileSync(path.join(root, file), 'utf8'), file)); }
    catch (error) { errors.push(`${file}: parse: ${error.message}`); }
  }
  return units;
}

function checkDeclarations(base, units, errors) {
  const baseItems = declarations(base);
  for (const item of baseItems) {
    const init = item.node.init;
    const isImport = init?.type === 'CallExpression' && init.callee?.name === 'require';
    if (!isImport && !OWNER.has(item.name)) errors.push(`${base.file}: ${item.name}: base declaration has no S1 owner`);
  }
  const original = baseItems.filter(item => OWNER.has(item.name));
  const moved = units.flatMap(declarations);
  for (const item of original) {
    const found = moved.filter(other => other.name === item.name);
    const file = `${DIR}/${OWNER.get(item.name)}`;
    if (found.length !== 1) { errors.push(`${file}: ${item.name}: expected one declaration, found ${found.length}`); continue; }
    const other = found[0];
    if (other.unit.file !== file) errors.push(`${other.unit.file}: ${item.name}: expected in ${file}`);
    if (item.name !== 'event' && (item.kind !== other.kind || !isDeepStrictEqual(clean(item.node, item.unit), clean(other.node, other.unit)))) errors.push(`${other.unit.file}: ${item.name}: syntax tree differs`);
    if (item.name !== 'event' && !isDeepStrictEqual(item.comments, other.comments)) errors.push(`${other.unit.file}: ${item.name}: comments differ`);
  }
  for (const [name, file] of OWNER) if (!original.some(item => item.name === name)) errors.push(`${DIR}/${file}: ${name}: absent from base`);
}

function checkComments(base, units, errors) {
  const header = base.ast.comments.find(c => c.loc.start.line === 4);
  const front = units.find(unit => unit.file === FRONT);
  if (header && !front?.ast.comments.some(c => c.type === header.type && c.value === header.value)) errors.push(`${FRONT}: header: base comment missing`);
  for (const [file, job] of FILES) {
    const unit = units.find(entry => entry.file === `${DIR}/${file}`);
    if (unit && !unit.ast.comments.some(c => c.type === 'Line' && c.value.trim() === job)) errors.push(`${unit.file}: job comment: missing or changed`);
  }
}

function walk(node, visit, parent = null) {
  if (!node || typeof node !== 'object') return;
  if (node.type) visit(node, parent);
  for (const [key, value] of Object.entries(node)) {
    if (['range', 'loc', 'tokens', 'comments'].includes(key)) continue;
    if (Array.isArray(value)) for (const child of value) walk(child, visit, node);
    else if (value && typeof value === 'object') walk(value, visit, node);
  }
}

function exportsOf(unit) {
  const result = [];
  for (const node of unit.ast.body) {
    const expr = node.expression;
    if (node.type === 'ExpressionStatement' && expr?.type === 'AssignmentExpression' && expr.operator === '=' && !expr.left?.computed && expr.left?.object?.name === 'module' && expr.left?.property?.name === 'exports' && expr.right?.type === 'ObjectExpression') result.push({ node, properties: expr.right.properties });
  }
  return result;
}

function patternBindings(pattern, path = [], result = []) {
  if (pattern.type === 'Identifier') result.push([pattern.name, path]);
  else if (pattern.type === 'ObjectPattern') for (const prop of pattern.properties) {
    if (prop.type === 'Property' && !prop.computed) patternBindings(prop.value, [...path, prop.key.name || prop.key.value], result);
  }
  return result;
}

function importBindings(unit) {
  const result = new Map();
  for (const node of unit.ast.body) {
    if (node.type !== 'VariableDeclaration') continue;
    for (const item of node.declarations) {
      const call = item.init;
      if (call?.type !== 'CallExpression' || call.callee.name !== 'require' || typeof call.arguments[0]?.value !== 'string') continue;
      for (const [name, path] of patternBindings(item.id)) result.set(name, { target: call.arguments[0].value, exported: path.length ? path.join('.') : null });
    }
  }
  return result;
}

function resolvedFile(unit, target) {
  if (!target.startsWith('.')) return target;
  let result = path.normalize(path.join(path.dirname(unit.file), target));
  if (!path.extname(result)) result += '.js';
  return result;
}

function checkFront(base, units, errors) {
  const front = units.find(unit => unit.file === FRONT);
  if (!front) return;
  const old = exportsOf(base), current = exportsOf(front);
  if (old.length !== 1 || current.length !== 1) { errors.push(`${FRONT}: exports: expected exactly one export object`); return; }
  const oldNames = old[0].properties.map(p => p.key?.name || p.key?.value);
  const props = current[0].properties;
  const names = props.map(p => p.key?.name || p.key?.value);
  if (!isDeepStrictEqual(oldNames, names)) errors.push(`${FRONT}: exports: names or order differ`);
  const imports = importBindings(front);
  for (const prop of props) {
    const name = prop.key?.name || prop.key?.value, local = prop.value?.name;
    const binding = imports.get(local);
    const expected = OWNER.get(name);
    if (!expected || !binding || binding.exported !== name || resolvedFile(front, binding.target) !== `${DIR}/${expected}`) {
      errors.push(`${FRONT}: ${name}: export does not resolve to original declaration`); continue;
    }
    const source = units.find(unit => unit.file === `${DIR}/${expected}`);
    const properties = source ? exportsOf(source).flatMap(entry => entry.properties) : [];
    if (!properties.some(entry => (entry.key?.name || entry.key?.value) === name && entry.value?.name === name)) errors.push(`${source?.file || expected}: ${name}: source export does not name declaration`);
  }
}

function requireCalls(unit) {
  const calls = [];
  walk(unit.ast, node => {
    if (node.type === 'CallExpression' && node.callee?.name === 'require' && typeof node.arguments[0]?.value === 'string') calls.push(node);
  });
  return calls;
}

function checkLoadRules(base, units, errors) {
  const constants = new Set(declarations(base).filter(item => item.kind !== 'function').map(item => item.name));
  constants.add('CONTINUE');
  const graph = new Map(units.map(unit => [unit.file, []]));
  const privateNames = ['defaultTraceLogger', 'limitRoomAsked', 'splitStates', 'activeWatchCalls', 'rosterWork', 'queueRetrySlots'];
  const weakMaps = [];
  for (const unit of units) walk(unit.ast, node => { if (node.type === 'NewExpression' && node.callee?.name === 'WeakMap') weakMaps.push(unit.file); });
  for (const unit of units.filter(entry => entry.file.startsWith(`${DIR}/`))) {
    const exports = exportsOf(unit);
    const decls = declarations(unit);
    const props = exports.flatMap(entry => entry.properties);
    for (const name of privateNames) if (props.some(p => (p.key?.name || p.key?.value) === name || p.value?.name === name)) errors.push(`${unit.file}: ${name}: private state exported`);
    const constExport = props.some(p => {
      if (decls.some(d => d.name === p.value?.name && d.kind !== 'function')) return true;
      const binding = resolveBinding(unit, p.value?.name, units).match(/^declaration:([^@]+)@/);
      return binding && constants.has(binding[1]);
    });
    const first = unit.ast.body.findIndex(node => !(node.type === 'ExpressionStatement' && node.directive === 'use strict'));
    if (exports.length !== 1) errors.push(`${unit.file}: exports: expected exactly one object`);
    else if (constExport ? unit.ast.body.at(-1) !== exports[0].node : unit.ast.body[first] !== exports[0].node) errors.push(`${unit.file}: exports: wrong position for ${constExport ? 'const' : 'function'} exports`);
    for (const call of requireCalls(unit)) {
      const target = resolvedFile(unit, call.arguments[0].value);
      if (target === FRONT) errors.push(`${unit.file}: require: front door forbidden`);
      if (graph.has(target)) {
        graph.get(unit.file).push(target);
        const top = unit.ast.body.some(node => node.type === 'VariableDeclaration' && node.declarations.some(decl => decl.init === call));
        if (!top) errors.push(`${unit.file}: require ${target}: new-file import is not top level`);
      }
    }
  }
  for (const name of privateNames) {
    const found = units.flatMap(declarations).filter(d => d.name === name);
    if (found.length !== 1) errors.push(`${DIR}/${OWNER.get(name)}: ${name}: expected one private state declaration, found ${found.length}`);
  }
  if (weakMaps.length !== 5) errors.push(`${[...new Set(weakMaps)].join(', ') || FRONT}: WeakMap: expected 5, found ${weakMaps.length}`);
  function reaches(start, target, visited = new Set()) {
    if (visited.has(start)) return false;
    visited.add(start);
    return (graph.get(start) || []).some(next => next === target || reaches(next, target, visited));
  }
  for (const unit of units.filter(entry => entry.file.startsWith(`${DIR}/`))) {
    const decls = declarations(unit), props = exportsOf(unit).flatMap(entry => entry.properties);
    if (props.some(p => {
      if (decls.some(d => d.name === p.value?.name && d.kind !== 'function')) return true;
      const binding = resolveBinding(unit, p.value?.name, units).match(/^declaration:([^@]+)@/);
      return binding && constants.has(binding[1]);
    }) && reaches(unit.file, unit.file)) errors.push(`${unit.file}: exports: const-exporting file in require loop`);
  }
}

function runtimeExports(baseSource, root, errors) {
  const code = `const Module = require('node:module'); const fs = require('node:fs'); const path = require('node:path'); const file = process.argv[1]; const m = new Module(file); m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file)); m._compile(fs.readFileSync(0, 'utf8'), file); process.stdout.write(JSON.stringify(Object.entries(m.exports).map(([name, value]) => [name, typeof value, typeof value === 'function' ? Function.prototype.toString.call(value) : null])));`;
  const oldFile = path.resolve(path.join(__dirname, '../../..'), FRONT);
  const newFile = path.resolve(root, FRONT);
  try {
    const run = (file, input) => JSON.parse(execFileSync(process.execPath, ['-e', code, file], { input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] }));
    const old = run(oldFile, baseSource), current = run(newFile, fs.readFileSync(newFile, 'utf8'));
    if (old.length !== current.length) errors.push(`${FRONT}: runtime exports: count differs`);
    for (let i = 0; i < Math.min(old.length, current.length); i++) {
      const [name, type, text] = old[i], [otherName, otherType, otherText] = current[i];
      if (name !== otherName || type !== otherType) errors.push(`${FRONT}: ${name}: runtime export name, order or type differs`);
      else if (type === 'function' && name !== 'event') {
        const normalize = (source, file) => source.replace(/require\((['"])(\.[^'"]+)\1\)/g, (_, quote, target) => `require(${quote}${resolvedFile({file}, target)}${quote})`);
        if (normalize(text, FRONT) !== normalize(otherText, `${DIR}/${OWNER.get(name)}`)) errors.push(`${FRONT}: ${name}: runtime function source differs`);
      }
    }
  } catch (error) { errors.push(`${FRONT}: runtime exports: ${error.stderr?.toString().split('\n').find(Boolean) || error.message}`); }
}

function scopeReferences(unit) {
  const scope = require(path.join(MODULES, 'eslint-scope'));
  return scope.analyze(unit.ast, { ecmaVersion: 2022, sourceType: 'script', nodejsScope: true });
}

function resolveBinding(unit, name, units, seen = new Set()) {
  const key = `${unit.file}#${name}`;
  if (seen.has(key)) return `cycle:${key}`;
  seen = new Set([...seen, key]);
  if ((OWNER.has(name) || name === 'CONTINUE' || STEP_ROWS.some(row => row[0] === name)) && declarations(unit).some(d => d.name === name)) return `declaration:${name}@${unit.file}`;
  for (const node of unit.ast.body) {
    if (node.type !== 'VariableDeclaration') continue;
    for (const decl of node.declarations) {
      const binding = patternBindings(decl.id).find(([local]) => local === name);
      if (!binding) continue;
      const properties = [...binding[1]];
      let init = decl.init;
      while (init?.type === 'MemberExpression' && !init.computed) {
        properties.unshift(init.property.name);
        init = init.object;
      }
      if (init?.type === 'Identifier') {
        const origin = resolveBinding(unit, init.name, units, seen).replace(/#\*$/, '');
        return properties.length ? `${origin}${origin.includes('#') ? '.' : '#'}${properties.join('.')}` : origin;
      }
      if (init?.type !== 'CallExpression' || init.callee?.name !== 'require' || typeof init.arguments[0]?.value !== 'string') return `local:${key}`;
      const target = resolvedFile(unit, init.arguments[0].value);
      const other = units.find(entry => entry.file === target);
      if (!other) return `module:${target}#${properties.join('.') || '*'}`;
      const property = properties.shift();
      const exportProp = exportsOf(other).flatMap(entry => entry.properties).find(p => (p.key?.name || p.key?.value) === property);
      if (!exportProp || exportProp.value?.type !== 'Identifier') return `missing-export:${target}#${property}`;
      const origin = resolveBinding(other, exportProp.value.name, units, seen).replace(/#\*$/, '');
      return properties.length ? `${origin}${origin.includes('#') ? '.' : '#'}${properties.join('.')}` : origin;
    }
  }
  return `global:${name}`;
}

function freeBindings(unit, item, units, scopes) {
  const found = new Map();
  for (const scope of scopes.scopes) for (const ref of scope.references) {
    const id = ref.identifier;
    if (id.range[0] < item.node.range[0] || id.range[1] > item.node.range[1]) continue;
    if (ref.resolved?.defs.some(def => def.name?.range[0] >= item.node.range[0] && def.name?.range[1] <= item.node.range[1])) continue;
    found.set(id.name, resolveBinding(unit, id.name, units));
  }
  return found;
}

function shadowLocation(unit, identifier, isBase) {
  const items = declarations(unit);
  for (const item of items) {
    if (identifier.range[0] < item.node.range[0] || identifier.range[1] > item.node.range[1]) continue;
    if (isBase && item.name === 'event') {
      const row = STEP_ROWS.find(([, first, last]) => identifier.loc.start.line >= first && identifier.loc.start.line <= last);
      if (!row) return null;
      const statements = item.node.body.body.filter(node => node.loc.start.line >= row[1] && node.loc.start.line <= row[2]);
      if (!statements.length) return null;
      return shadowAnchor(unit, row[0], identifier, [statements[0].range[0], statements.at(-1).range[1]]);
    }
    if (!isBase && STEP_ROWS.some(row => row[0] === item.name)) {
      if (item.node.type !== 'FunctionDeclaration') return null;
      const statements = stepParts(item).body;
      if (!statements.length || !statements.some(node => identifier.range[0] >= node.range[0] && identifier.range[1] <= node.range[1])) return null;
      return shadowAnchor(unit, item.name, identifier, [statements[0].range[0], statements.at(-1).range[1]]);
    }
    if (OWNER.has(item.name) && item.name !== 'event') return shadowAnchor(unit, item.name, identifier, item.node.range);
  }
  return null;
}

function shadowAnchor(unit, declaration, identifier, range) {
  const index = unit.ast.tokens.filter(token => token.range[0] >= range[0] && token.range[1] <= identifier.range[0]).length;
  return `${declaration}:${identifier.name}:${index}`;
}

function baseShadows(base, manager) {
  const moduleScope = manager.scopes.find(scope => scope.type === 'function' && scope.block === base.ast);
  const names = new Set(moduleScope.variables.map(variable => variable.name));
  const result = new Set();
  for (const scope of manager.scopes) {
    if (scope === moduleScope || scope.type === 'global') continue;
    for (const variable of scope.variables) {
      if (!names.has(variable.name)) continue;
      for (const def of variable.defs) {
        if (!def.name?.range) continue;
        const location = shadowLocation(base, def.name, true);
        if (location) result.add(location);
      }
    }
  }
  return result;
}

function checkShadow(unit, name, imported, variables, baseline, errors, accepted) {
  for (const variable of variables) {
    if (variable === imported) continue;
    for (const def of variable.defs) {
      const location = def.name?.range && shadowLocation(unit, def.name, false);
      if (location && baseline.has(location)) accepted.add(`${unit.file}: ${location.split(':').slice(0, 2).join(': ')}`);
      else errors.push(`${unit.file}: ${name}: shadowed import at line ${def.name?.loc.start.line || '?'} has no matching base binding`);
    }
  }
}

function checkImports(base, units, errors, accepted) {
  const scopes = new Map([base, ...units].map(unit => [unit, scopeReferences(unit)]));
  const baseline = baseShadows(base, scopes.get(base));
  const baseItems = declarations(base).filter(item => OWNER.has(item.name) && item.name !== 'event');
  const resultItems = units.flatMap(declarations);
  for (const item of baseItems) {
    const matches = resultItems.filter(other => other.name === item.name);
    if (matches.length !== 1) continue;
    const other = matches[0];
    const before = freeBindings(base, item, [base], scopes.get(base));
    const after = freeBindings(other.unit, other, units, scopes.get(other.unit));
    for (const name of new Set([...before.keys(), ...after.keys()])) {
      const left = before.get(name)?.replace(`@${FRONT}`, `@${DIR}/${OWNER.get(name)}`);
      if (left !== after.get(name)) errors.push(`${other.unit.file}: ${item.name}: binding ${name} differs (${left} vs ${after.get(name)})`);
    }
  }
  const knownGlobals = require(path.join(MODULES, 'globals'));
  const globals = { ...knownGlobals.node, ...knownGlobals.es2021 };
  for (const unit of units) {
    const manager = scopes.get(unit), bindings = importBindings(unit);
    for (const name of bindings.keys()) {
      const variables = manager.scopes.flatMap(scope => scope.variables).filter(variable => variable.name === name);
      const imported = variables.find(variable => variable.defs.some(def => def.node?.init?.callee?.name === 'require'));
      if (!imported?.references.some(ref => ref.isRead())) errors.push(`${unit.file}: ${name}: unused import`);
      checkShadow(unit, name, imported, variables, baseline, errors, accepted);
      if (resolveBinding(unit, name, units).startsWith('missing-export:')) errors.push(`${unit.file}: ${name}: imported export is missing`);
    }
    for (const ref of manager.globalScope.through) if (!(ref.identifier.name in globals)) errors.push(`${unit.file}: ${ref.identifier.name}: undefined name`);
  }
}

const STEP_ROWS = [
  ['openEvent', 3821, 3851, 'event-intake.js'], ['checkLaunch', 3852, 3901, 'event-intake.js'],
  ['routeSideEvents', 3902, 3956, 'event-intake.js'], ['classifyTurn', 3957, 4034, 'event-intake.js'],
  ['matchTurn', 4035, 4111, 'event-intake.js'], ['recordReadings', 4112, 4167, 'event-limits.js'],
  ['attributeLimit', 4168, 4204, 'event-limits.js'], ['applyLimit', 4205, 4273, 'event-limits.js'],
  ['applyFailure', 4274, 4330, 'event-turns.js'], ['applyReady', 4331, 4395, 'event-turns.js'],
  ['applyTurnEnd', 4396, 4529, 'event-turns.js'], ['applyPrompt', 4530, 4571, 'event-finish.js'],
  ['settleTurnEnd', 4572, 4637, 'event-finish.js'], ['finishTurn', 4638, 4693, 'event-finish.js'],
  ['saveAndDeliver', 4694, 4749, 'event-finish.js'],
];

function boundNames(node, out = []) {
  if (!node) return out;
  if (node.type === 'Identifier') out.push(node.name);
  else if (node.type === 'AssignmentPattern') boundNames(node.left, out);
  else if (node.type === 'ObjectPattern') for (const prop of node.properties) boundNames(prop.value || prop.argument, out);
  else if (node.type === 'ArrayPattern') for (const item of node.elements) boundNames(item, out);
  else if (node.type === 'RestElement') boundNames(node.argument, out);
  return out;
}

function contextLine(node) {
  if (node?.type !== 'VariableDeclaration' || node.declarations.length !== 1) return null;
  const decl = node.declarations[0];
  if (decl.id.type !== 'ObjectPattern' || decl.init?.name !== 'ctx') return null;
  if (decl.id.properties.some(prop => prop.type !== 'Property' || !prop.shorthand || prop.value.type !== 'Identifier')) return null;
  return { kind: node.kind, names: decl.id.properties.map(prop => prop.value?.name) };
}

function writeBack(node) {
  const call = node?.expression;
  if (node?.type !== 'ExpressionStatement' || call?.type !== 'CallExpression' || call.callee?.object?.name !== 'Object' || call.callee.property?.name !== 'assign' || call.arguments.length !== 2 || call.arguments[0]?.name !== 'ctx' || call.arguments[1]?.type !== 'ObjectExpression') return null;
  const props = call.arguments[1].properties;
  if (props.some(prop => prop.type !== 'Property' || !prop.shorthand || prop.value.type !== 'Identifier')) return null;
  return props.map(prop => prop.value?.name);
}

function stepParts(item) {
  const body = [...item.node.body.body];
  const reads = [], seen = [];
  while (contextLine(body[0]) && reads.length < 2) { const line = contextLine(body.shift()); reads.push(line); }
  let continuation = false, writes = null;
  const last = body.at(-1);
  if (last?.type === 'ReturnStatement' && last.argument?.name === 'CONTINUE') { continuation = true; body.pop(); }
  if (writeBack(body.at(-1))) writes = writeBack(body.pop());
  return { body, reads, writes: writes || seen, continuation };
}

function checkAllComments(base, units, errors) {
  const key = comment => `${comment.type}:${comment.value}`;
  const expected = base.ast.comments.map(key).concat(FILES.map(([, job]) => `Line: ${job}`)).sort();
  const actual = units.flatMap(unit => unit.ast.comments.map(key)).sort();
  if (!isDeepStrictEqual(expected, actual)) {
    const count = (list, value) => list.filter(item => item === value).length;
    for (const value of new Set([...expected, ...actual])) {
      if (count(expected, value) !== count(actual, value)) {
        const file = units.find(unit => unit.ast.comments.some(comment => key(comment) === value))?.file || base.file;
        errors.push(`${file}: comment ${JSON.stringify(value)}: expected ${count(expected, value)}, found ${count(actual, value)}`);
      }
    }
  }
}

function checkEvent(base, units, errors) {
  const old = declarations(base).find(item => item.name === 'event');
  const eventUnit = units.find(unit => unit.file === `${DIR}/event.js`);
  const current = eventUnit && declarations(eventUnit).find(item => item.name === 'event');
  if (!old || !current) return;
  if (old.node.type !== 'FunctionDeclaration' || current.node.type !== 'FunctionDeclaration') { errors.push(`${eventUnit.file}: event: expected a function declaration`); return; }
  const names = old.node.params.flatMap(param => boundNames(param));
  const expected = parse(`async function event(${base.source.slice(old.node.params[0].range[0], old.node.params.at(-1).range[1])}) { const ctx = { ${names.join(', ')} }; for (const step of STEPS) { const result = await step(ctx); if (result !== CONTINUE) return result; } }`, eventUnit.file).ast.body[0];
  if (!isDeepStrictEqual(clean(expected, eventUnit), clean(current.node, eventUnit))) errors.push(`${eventUnit.file}: event: signature or loop shape differs`);
  const continuation = importBindings(eventUnit).get('CONTINUE');
  if (!continuation || continuation.exported !== 'CONTINUE' || resolvedFile(eventUnit, continuation.target) !== `${DIR}/event-continue.js`) errors.push(`${eventUnit.file}: event: CONTINUE import differs`);
  for (const [name, , , file] of STEP_ROWS) {
    const binding = importBindings(eventUnit).get(name);
    const source = units.find(unit => unit.file === `${DIR}/${file}`);
    const exported = source && exportsOf(source).flatMap(entry => entry.properties).some(prop => (prop.key?.name || prop.key?.value) === name && prop.value?.name === name);
    if (!binding || binding.exported !== name || resolvedFile(eventUnit, binding.target) !== `${DIR}/${file}` || !exported) errors.push(`${eventUnit.file}: ${name}: step binding or export differs`);
  }
  if (exportsOf(eventUnit).flatMap(entry => entry.properties).some(prop => prop.value?.name === 'STEPS' || (prop.key?.name || prop.key?.value) === 'STEPS')) errors.push(`${eventUnit.file}: STEPS: must not be exported`);
  const stepsDecl = declarations(eventUnit).filter(item => item.name === 'STEPS');
  const steps = stepsDecl[0]?.node.init;
  if (stepsDecl.length !== 1 || stepsDecl[0].kind !== 'const' || steps?.type !== 'ArrayExpression' || !isDeepStrictEqual(steps.elements.map(e => e?.name), STEP_ROWS.map(row => row[0]))) errors.push(`${eventUnit.file}: STEPS: order differs`);
  const continueUnit = units.find(unit => unit.file === `${DIR}/event-continue.js`);
  if (continueUnit && resolveBinding(continueUnit, 'Symbol', units) !== 'global:Symbol') errors.push(`${continueUnit.file}: CONTINUE: Symbol is shadowed`);
  if (!continueUnit || !isDeepStrictEqual(clean(continueUnit.ast.body.filter(n => n.directive !== 'use strict'), continueUnit), clean(parse("const CONTINUE = Symbol('continue'); module.exports = { CONTINUE };", continueUnit?.file || '').ast.body, continueUnit || eventUnit))) errors.push(`${DIR}/event-continue.js: CONTINUE: declaration or export differs`);
  const all = units.flatMap(declarations);
  for (const [index, [name, first, last, file]] of STEP_ROWS.entries()) {
    const found = all.filter(item => item.name === name);
    if (found.length !== 1) { errors.push(`${DIR}/${file}: ${name}: expected one step, found ${found.length}`); continue; }
    const item = found[0], node = item.node;
    if (item.unit.file !== `${DIR}/${file}` || node.type !== 'FunctionDeclaration' || !node.async || node.generator || node.params.length !== 1 || node.params[0]?.name !== 'ctx') errors.push(`${item.unit.file}: ${name}: step signature or owner differs`);
    if (node.type !== 'FunctionDeclaration') continue;
    const parts = stepParts(item);
    if (parts.writes.length && resolveBinding(item.unit, 'Object', units) !== 'global:Object') errors.push(`${item.unit.file}: ${name}: Object.assign does not use the global Object`);
    if (index < 14 ? !parts.continuation : parts.continuation || parts.writes.length) errors.push(`${item.unit.file}: ${name}: continuation or final return differs`);
    if (parts.reads.some((line, n) => line.kind !== (n === 0 && line.kind === 'const' ? 'const' : 'let')) || parts.reads.filter(line => line.kind === 'const').length > 1 || parts.reads.filter(line => line.kind === 'let').length > 1) errors.push(`${item.unit.file}: ${name}: ctx declaration shape differs`);
    const original = old.node.body.body.filter(statement => statement.loc.start.line >= first && statement.loc.start.line <= last);
    if (!isDeepStrictEqual(clean(original, base), clean(parts.body, item.unit))) errors.push(`${item.unit.file}: ${name}: original statements differ`);
    const anchors = (unit, statements, comments) => comments.map(c => [c.type, c.value, unit.ast.tokens.filter(t => statements.some(statement => t.range[0] >= statement.range[0] && t.range[1] <= statement.range[1]) && t.range[1] <= c.range[0]).length]);
    const comments = anchors(base, original, base.ast.comments.filter(c => c.loc.start.line >= first && c.loc.end.line <= last));
    const actual = anchors(item.unit, parts.body, item.unit.ast.comments.filter(c => c.range[0] >= node.body.range[0] && c.range[1] <= node.body.range[1]));
    if (!isDeepStrictEqual(comments, actual)) errors.push(`${item.unit.file}: ${name}: comments differ`);
    const imported = importBindings(item.unit).get('CONTINUE');
    if (index < 14 && (!imported || imported.exported !== 'CONTINUE' || resolvedFile(item.unit, imported.target) !== `${DIR}/event-continue.js`)) errors.push(`${item.unit.file}: ${name}: CONTINUE import differs`);
  }
}

function equalNames(left, right) {
  return left.length === right.length && new Set(left).size === left.length && left.every(name => right.includes(name));
}

function checkStepValues(base, units, errors) {
  const old = declarations(base).find(item => item.name === 'event');
  if (!old) return;
  const manager = scopeReferences(base), scope = manager.acquire(old.node);
  const variables = scope.variables.filter(variable => variable.defs.length);
  const all = units.flatMap(declarations);
  for (const [name, first, last, file] of STEP_ROWS) {
    const item = all.find(entry => entry.name === name);
    if (!item || item.node.type !== 'FunctionDeclaration') continue;
    const parts = stepParts(item), constants = [], mutable = [], written = [];
    for (const variable of variables) {
      const local = variable.defs[0].name.loc.start.line >= first && variable.defs[0].name.loc.start.line <= last;
      const references = variable.references.filter(ref => ref.identifier.loc.start.line >= first && ref.identifier.loc.start.line <= last);
      if (references.length && !local) {
        (references.some(ref => ref.isWrite()) ? mutable : constants).push(variable.name);
        if (variable.defs[0].name.loc.start.line > last) errors.push(`${DIR}/${file}: ${name}: ${variable.name} is used before an earlier step provides it`);
      }
      if ((local || references.some(ref => ref.isWrite())) && variable.references.some(ref => ref.isRead() && ref.identifier.loc.start.line > last)) written.push(variable.name);
    }
    const constNames = parts.reads.filter(line => line.kind === 'const').flatMap(line => line.names);
    const letNames = parts.reads.filter(line => line.kind === 'let').flatMap(line => line.names);
    for (const [label, actual, expected] of [['const ctx', constNames, constants], ['let ctx', letNames, mutable], ['write-back', parts.writes, written]]) {
      if (!equalNames(actual, expected)) errors.push(`${DIR}/${file}: ${name}: ${label} differs (expected ${expected.join(', ')}, found ${actual.join(', ')})`);
    }
  }
}

function checkClosures(base, errors) {
  const old = declarations(base).find(item => item.name === 'event');
  if (!old) return;
  const manager = scopeReferences(base), eventScope = manager.acquire(old.node);
  const variables = eventScope.variables.filter(variable => variable.defs.length);
  const closures = [];
  for (const variable of variables) {
    const definition = variable.defs[0], node = definition.node;
    const fn = node.type === 'FunctionDeclaration' ? node : node.init;
    if (!fn || !['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(fn.type)) continue;
    const creation = fn.loc.start.line;
    const step = STEP_ROWS.findIndex(([, first, last]) => creation >= first && creation <= last);
    if (step >= 0 && variable.references.some(ref => ref.isRead() && ref.identifier.loc.start.line > STEP_ROWS[step][2])) closures.push({ fn, step, name: variable.name, laterOnly: false });
  }
  function visit(node, ancestors = []) {
    if (!node || typeof node !== 'object') return;
    if (['FunctionExpression', 'ArrowFunctionExpression'].includes(node.type)) {
      const parent = ancestors.at(-1);
      const step = STEP_ROWS.findIndex(([, first, last]) => node.loc.start.line >= first && node.loc.start.line <= last);
      const synchronous = !node.async && parent?.type === 'CallExpression' && parent.arguments.includes(node)
        && parent.callee?.type === 'MemberExpression'
        && ['every', 'filter', 'find', 'findIndex', 'flatMap', 'forEach', 'map', 'reduce', 'some', 'sort'].includes(parent.callee.property?.name);
      const returned = ancestors.some(ancestor => ancestor.type === 'ReturnStatement' && old.node.body.body.some(statement => statement.range[0] <= ancestor.range[0] && statement.range[1] >= ancestor.range[1]) && !ancestors.some(inner => inner !== old.node && ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(inner.type) && inner.range[0] < ancestor.range[0] && inner.range[1] > ancestor.range[1]));
      if (step >= 0 && !synchronous && !returned) closures.push({ fn: node, step, name: 'escaping callback', laterOnly: true });
    }
    const next = node.type ? [...ancestors, node] : ancestors;
    for (const [key, child] of Object.entries(node)) {
      if (['range', 'loc', 'tokens', 'comments'].includes(key)) continue;
      if (Array.isArray(child)) for (const value of child) visit(value, next);
      else if (child && typeof child === 'object') visit(child, next);
    }
  }
  visit(old.node);
  for (const { fn, step, name, laterOnly } of closures) {
    for (const variable of variables) {
      const reads = variable.references.some(ref => ref.isRead() && ref.identifier.range[0] >= fn.range[0] && ref.identifier.range[1] <= fn.range[1]);
      const writes = variable.references.some(ref => ref.isWrite() && ref.identifier.range[0] > fn.range[1] && (!laterOnly || ref.identifier.loc.start.line > STEP_ROWS[step][2]));
      if (reads && writes) errors.push(`${DIR}/${STEP_ROWS[step][3]}: ${name}: closure reads ${variable.name} reassigned after creation`);
    }
  }
}

function checkStepImports(base, units, errors) {
  const old = declarations(base).find(item => item.name === 'event');
  if (!old) return;
  const baseScope = scopeReferences(base), local = new Set(baseScope.acquire(old.node).variables.map(v => v.name));
  const all = units.flatMap(declarations);
  for (const [name, first, last, file] of STEP_ROWS) {
    const item = all.find(entry => entry.name === name);
    if (!item || item.node.type !== 'FunctionDeclaration') continue;
    const original = old.node.body.body.filter(node => node.loc.start.line >= first && node.loc.start.line <= last);
    if (!original.length) continue;
    const fragment = { node: { range: [original[0].range[0], original.at(-1).range[1]] } };
    const before = freeBindings(base, fragment, [base], baseScope);
    const statements = stepParts(item).body;
    const fragmentAfter = statements.length ? { node: { range: [statements[0].range[0], statements.at(-1).range[1]] } } : { node: { range: [0, 0] } };
    const after = freeBindings(item.unit, fragmentAfter, units, scopeReferences(item.unit));
    for (const name of local) before.delete(name);
    for (const name of local) after.delete(name);
    after.delete('ctx'); after.delete('CONTINUE');
    for (const binding of new Set([...before.keys(), ...after.keys()])) {
      const left = before.get(binding)?.replace(`@${FRONT}`, `@${DIR}/${OWNER.get(binding)}`);
      if (left !== after.get(binding)) errors.push(`${DIR}/${file}: ${name}: binding ${binding} differs (${left} vs ${after.get(binding)})`);
    }
  }
}

function checkStatements(units, errors) {
  for (const [name, file] of [['STEPS', 'event.js'], ['CONTINUE', 'event-continue.js']]) {
    const found = units.flatMap(declarations).filter(item => item.name === name);
    if (found.length !== 1 || found[0].unit.file !== `${DIR}/${file}`) errors.push(`${DIR}/${file}: ${name}: expected one declaration in its owner`);
  }
  for (const unit of units) {
    if (unit.ast.body[0]?.directive !== 'use strict') errors.push(`${unit.file}: directive: missing first use strict`);
    const permitted = new Set([...OWNER.keys(), 'STEPS', 'CONTINUE', ...STEP_ROWS.map(row => row[0])]);
    for (const node of unit.ast.body) {
      if (node.type === 'ExpressionStatement' && node.directive === 'use strict') continue;
      if (exportsOf(unit).some(entry => entry.node === node)) continue;
      if (node.type === 'FunctionDeclaration' && permitted.has(node.id.name)) continue;
      if (node.type === 'VariableDeclaration' && node.declarations.every(decl => {
        if (decl.id.type === 'Identifier' && permitted.has(decl.id.name)) return true;
        return decl.init?.type === 'CallExpression' && decl.init.callee?.name === 'require' && typeof decl.init.arguments[0]?.value === 'string';
      })) continue;
      errors.push(`${unit.file}: line ${node.loc.start.line}: unexpected top-level statement`);
    }
  }
}

function main() {
  const args = process.argv.slice(2);
  const baseIndex = args.indexOf('--base');
  const rootIndex = args.indexOf('--root');
  if (baseIndex < 0 || !args[baseIndex + 1]) throw Error('usage: compare.js --base <commit> [--root <dir>]');
  const root = path.resolve(rootIndex < 0 ? path.join(__dirname, '../../..') : args[rootIndex + 1]);
  const source = execFileSync('git', ['show', `${args[baseIndex + 1]}:${FRONT}`], { cwd: path.join(__dirname, '../../..'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const base = parse(source, FRONT);
  const errors = [], accepted = new Set();
  const files = checkFiles(root, errors);
  const units = readUnits(root, files, errors);
  checkDeclarations(base, units, errors);
  checkComments(base, units, errors);
  checkAllComments(base, units, errors);
  checkLoadRules(base, units, errors);
  checkFront(base, units, errors);
  checkImports(base, units, errors, accepted);
  checkEvent(base, units, errors);
  checkStepValues(base, units, errors);
  checkClosures(base, errors);
  checkStepImports(base, units, errors);
  checkStatements(units, errors);
  runtimeExports(source, root, errors);
  if (errors.length) { for (const error of errors) console.error(error); process.exitCode = 1; }
  else console.log(`passed; accepted base shadows: ${[...accepted].sort().join('; ') || 'none'}`);
}

try { main(); } catch (error) { console.error(`compare: ${error.message}`); process.exitCode = 1; }

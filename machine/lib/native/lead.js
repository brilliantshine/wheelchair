'use strict';

const shellInstructions = '\n\nOn this trusted checkout use wheelchair_shell for shell commands, including Git, gh and full tests. '
  + 'Use the existing wc.js and card.js commands for role operations without a dedicated tool. '
  + 'When running is true, use wheelchair_shell_wait with the job ID until exit. Do not run the same command again or end the turn while waiting. A wait may return early with the job still running because a message or report arrived. Act on it, then wait again with the same job. Answer a user message in visible text before your next tool call (one quick read-only check to get the status may come first).';

const { PROJECT_SERVER_TOOLS, isContextTool, describeSession } = require('./tools');
function nativeToolSteering(toolNames, displayName = 'Antigravity') {
  const list = [...new Set((Array.isArray(toolNames) ? toolNames : [])
    .filter(name => typeof name === 'string' && (/^wheelchair_[a-z0-9_]+$/.test(name) || PROJECT_SERVER_TOOLS.includes(name)) && !isContextTool(name)))];
  const has = name => list.includes(name);
  const parts = [];
  if (has('wheelchair_shell')) {
    parts.push(has('wheelchair_shell_wait')
      ? 'wheelchair_shell and wheelchair_shell_wait for shell commands (including wc.js and card.js)'
      : 'wheelchair_shell for shell commands');
  }
  if (has('wheelchair_check')) parts.push('wheelchair_check for sandboxed commands and checks');
  if (has('wheelchair_edit')) parts.push('wheelchair_edit for file edits');
  if (has('wheelchair_snapshot')) parts.push('wheelchair_snapshot for reading committed files');
  const docTools = ['wheelchair_read_document', 'wheelchair_document'].filter(has);
  if (docTools.length) parts.push(docTools.join(' and ') + ' for plan documents');
  if (has('wheelchair_read_attachment')) parts.push('wheelchair_read_attachment for attachments and images');
  const workflowTools = list.filter(name => ![
    'wheelchair_shell', 'wheelchair_shell_wait', 'wheelchair_check', 'wheelchair_edit',
    'wheelchair_snapshot', 'wheelchair_read_document', 'wheelchair_document', 'wheelchair_read_attachment',
  ].includes(name));
  if (workflowTools.length) parts.push(workflowTools.join(', '));
  const useLine = parts.length
    ? ` Use Wheelchair's tools for this session: ${parts.join('; ')}.`
    : ' Use only the tools exposed by Wheelchair for this session.';
  return `\n\n${displayName} built-in shell, file editing, and file browsing tools (such as run_command) are blocked in this session and will end your turn immediately.`
    + useLine
    + ' If your available Wheelchair tools cannot perform an action your task requires, stop and report the limitation through your role\'s normal reporting path instead of calling a built-in tool.';
}
const agyToolSteering = nativeToolSteering;

// The existing authenticated lead-input API carries native launch identity in
// session_instance and pane_generation. Terminal evidence never participates.
const { setTimeout: delay } = require('node:timers/promises');
const { digest, validId } = require('./journal');

const refuse = (status, message) => Object.assign(Error(message), { status });
function scope(handle) {
  const { instance, generation } = handle.launch;
  return { protocol: 1, session_instance: instance, pane_generation: generation, account: handle.account };
}

function checkLaunch(handle, input) {
  if (input?.account !== handle.account || input?.session_instance !== handle.launch.instance
      || input?.pane_generation !== handle.launch.generation) throw refuse(409, 'stale native launch');
}

function deliveryId(handle, row) {
  const hash = digest([handle.launch, row.seq]);
  return [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join('-');
}

function refusalError(row, displayName = 'Antigravity') {
  const refusal = row.refusal;
  if (!refusal) return null;
  const tool = typeof refusal.tool === 'string' && refusal.tool ? refusal.tool : 'a tool';
  const action = refusal.declined ? `after the user declined ${tool}` : `after refusing ${tool}`;
  if (row.missingContext || refusal.outcome === 'context') {
    return `${displayName} ended the turn ${action} before confirming the handoff`;
  }
  if (refusal.outcome === 'not_retried') {
    return `${displayName} ended the turn ${action}. This kind of turn is not retried automatically`;
  }
  return `${displayName} ended the turn ${action}. The automatic retry limit was reached`;
}

function completion(handle, row) {
  const displayName = (handle?.cli && require('../../../connectors').manifest(handle.cli)?.displayName) || 'The provider';
  const refusal = row.refusal;
  const refusalPayload = refusal ? {
    tool: typeof refusal.tool === 'string' && refusal.tool ? refusal.tool : 'a tool',
    declined: Boolean(refusal.declined),
    outcome: refusal.outcome,
    ...(Number.isInteger(refusal.attempt) ? { attempt: refusal.attempt } : {}),
    ...(refusal.comparisonVerifier ? { comparison_verifier: true } : {}),
    ...(refusal.outcome === 'recoverable' && Array.isArray(handle.agyTools) ? { tools: handle.agyTools } : {}),
  } : null;
  const error = row.status === 'failed'
    ? (row.authenticationFailed ? 'Provider authentication failed'
      : row.limited ? 'The provider reported a usage limit'
        : refusal ? refusalError(row, displayName)
          : row.missingReport ? 'No verified final answer for this assignment'
            : row.missingContext ? 'The lead did not confirm the handoff'
              : 'Native turn failed')
    : null;
  return {
    ...scope(handle), delivery_id: deliveryId(handle, row), thread_id: handle.thread, session: handle.launch.name,
    type: row.status === 'failed' ? 'turn-failed' : 'turn-ended',
    ...(error ? { error } : {}),
    ...(row.report && row.status === 'completed' ? { 'last-assistant-message': require('./report').read(handle, row) } : {}),
    ...(row.missingContext ? { native_context_failed: true } : {}),
    ...(row.missingReport ? { native_missing_report: true } : {}),
    ...(row.emptyOutput ? { native_empty_output: true } : {}),
    ...(row.authenticationFailed ? { native_auth_failed: true } : {}),
    ...(row.limited ? { native_limit: true } : {}),
    ...(refusalPayload ? { native_refusal: refusalPayload } : {}),
    ...(row.status === 'interrupted' ? { interrupted: true } : {}),
    ...(row.followId ? { follow_update: { submit_id: row.followId, state: 'consumed', turn_ended: true } } : {}),
    native_outcome: row.status, receipt_turn_id: row.turn, observed_at: row.at,
  };
}

async function status(owners, handle) {
  if (owners.service?.sessions?.[handle.launch.name]?.native_initial_pending) throw refuse(503, 'native role input unconfirmed');
  const state = await owners.inspect(handle.launch);
  if (state.process !== 'running') throw refuse(503, 'native runner unavailable');
  return { ...scope(handle), enrolled: true, enrollment_id: handle.launch.instance, turn_id: state.turn,
    ...(require('./lifecycle').idle(state) ? { idle_boundary: digest([handle.launch, state.latest]) } : {}),
    transport: 'native', native_work: state.work, native_runtime: { version: state.version, capabilities: state.capabilities } };
}

async function receipt(owners, handle, id, wait = false, timeout = 3000) {
  const base = { ...scope(handle), id };
  const pending = { disposition: 'pending', reason: 'Waiting for native input evidence' };
  const deadline = Date.now() + (wait ? timeout : 0);
  let interval = 25;
  do {
    const record = await owners.command(handle.launch, { op: 'receipt', id, detail: true });
    if (record?.recorded === false && (record.current_turn_id === null || typeof record.current_turn_id === 'string')) {
      return { ...base, ...pending, recorded: false, current_turn_id: record.current_turn_id };
    }
    if (record?.follow) base.follow_update = { state: record.outcome === 'refused' ? 'no_effect' : 'uncertain', turn_ended: false };
    if (record?.outcome === 'accepted') {
      const state = await owners.command(handle.launch, { op: 'turn', turn: record.turn });
      if (record.follow && ['started', 'settled'].includes(state?.type)) {
        base.follow_update = { state: 'consumed', turn_ended: state.type === 'settled' };
      }
      const accepted = { ...base, disposition: 'accepted', turn_id: record.turn,
        ...(record.transcript_record ? { transcript_record: record.transcript_record } : {}) };
      if (state?.type === 'settled') return { ...accepted, turn_state: 'ended', completion: completion(handle, state) };
      if (state?.type === 'started') return { ...accepted, turn_state: 'active' };
    }
    if (record?.outcome === 'uncertain' && record.turn) {
      const state = await owners.command(handle.launch, { op: 'turn', turn: record.turn });
      if (state?.type === 'settled') return { ...base, ...pending, uncertain: true, turn_state: 'ended' };
    }
    if (record?.outcome === 'refused') return { ...base, disposition: 'no_effect' };
    if (!record) {
      let stopped = false;
      try { stopped = owners.saved(handle).process === 'stopped'; } catch {}
      if (stopped) return { ...base, disposition: 'unsent' };
    }
    if (Date.now() >= deadline) break;
    await delay(Math.min(interval, Math.max(0, deadline - Date.now())));
    interval = Math.min(250, interval * 2);
  } while (true);
  return { ...base, ...pending };
}

async function finalizeReceipt(owners, handle, id, input) {
  if (!validId(id)) throw refuse(400, 'invalid native submit ID');
  if (input?.session_instance !== handle.launch.instance
      || input?.pane_generation !== handle.launch.generation) throw refuse(409, 'stale native launch');
  const current = await receipt(owners, handle, id);
  // A refused journal receipt already fences reuse of this ID. Missing or
  // uncertain receipts have no such proof, even after the runner stops.
  if (current.disposition === 'no_effect') {
    return { ...current, disposition: 'unsent', permanent: true };
  }
  return current;
}

async function submit(owners, handle, input, timeout, initial = false) {
  const { launch } = handle;
  if (!validId(input?.id) || typeof input.text !== 'string' || !input.text
      || !['ordinary', 'send_now'].includes(input.intent)) throw refuse(400, 'invalid native input');
  checkLaunch(handle, input);
  const follow = input.kind === 'follow_update';
  const project = owners.service?.sessions?.[launch.name];
  if (project?.native_initial_pending && !initial) {
    throw refuse(503, 'native role input unconfirmed');
  }
  if (follow && (!project?.project_lead || project.follow_update_protocol !== 2 || input.intent !== 'ordinary'
      || input.text.split(/\r?\n/, 1)[0] !== '[wc:follow-update ' + input.id + ']'
      || (input.follow_update_delegated !== undefined && typeof input.follow_update_delegated !== 'boolean'))) {
    throw refuse(409, 'invalid follow update');
  }
  if (!follow && input.follow_update_delegated !== undefined) throw refuse(409, 'invalid follow authority');
  const steering = input.intent === 'send_now';
  if (steering && (!validId(input.turn_id) || (input.kind !== 'user' && input.report !== true)))
    throw refuse(409, 'invalid steering target');
  const report = steering && Object.hasOwn(input, 'report');
  if (report && typeof input.report !== 'boolean') throw refuse(400, 'invalid report flag');
  try {
    const initialize = project?.idle_start && input.kind === 'initialize';
    let text = input.text;
    if (initialize) {
      const adapter = require('../../../connectors').machine(project.cli);
      const prompt = require('node:path').join(owners.service.stateDir, 'prompts', launch.name + '.md');
      const role = await require('node:fs/promises').readFile(prompt, 'utf8');
      if (digest(role) !== handle.roleDigest) throw refuse(409, 'native role changed');
      const initial = { role: project.role, brief: text };
      text = adapter.native.roleInput ? adapter.native.roleInput(initial, launch.name, role)
        : adapter.firstMessage(initial, prompt, launch.name);
      if (handle.sessionInstructions) text += handle.sessionInstructions;
      else {
        if (handle.coordinatorShell) text += shellInstructions;
        const manifest = require('../../../connectors').manifest(handle.cli);
        if (manifest?.nativeRefusalRecovery) text += nativeToolSteering(handle.agyTools, manifest.displayName);
      }
    }
    await owners.command(launch, { op: steering ? 'steer' : 'submit', id: input.id, text, initialize,
      ...(follow ? { follow: input.follow_update_delegated ? 'delegated' : 'read-only' } : {}),
      ...(input.kind === 'consultation' ? { deadline: input.deadline } : {}),
      context: !steering && (input.kind === 'initialize' || input.restart_context === true && input.kind !== 'user'),
      ...(report ? { report: input.report } : {}),
      ...(steering ? { turn: input.turn_id } : {}) });
  } catch (error) {
    if (['manual control', 'stale turn', 'turn unavailable', 'session busy', 'input pending'].includes(error.message)) {
      return { ...scope(handle), id: input.id, disposition: 'no_effect', reason: error.message,
        ...(follow ? { follow_update: { state: 'no_effect', turn_ended: false } } : {}) };
    }
    if (error.message === 'conflicting submit ID') throw refuse(409, error.message);
    throw error;
  }
  // ACP confirms a prompt with the first model activity. Keep observing the
  // original request below the hub's 10s deadline instead of waiting for a queue sweep.
  const wait = input.kind === 'user' && require('../../../connectors').manifest(handle.cli)?.nativeAcp ? 8000 : undefined;
  return receipt(owners, handle, input.id, true, timeout ?? wait);
}

async function reportNotice(owners, handle, input) {
  checkLaunch(handle, input);
  if (!validId(input.turn_id) || typeof input.key !== 'string' || !input.key.length || input.key.length > 200)
    throw refuse(400, 'invalid report notice');
  try {
    return await owners.command(handle.launch, { op: 'report-notice', turn: input.turn_id, key: input.key });
  } catch (error) {
    if (['stale turn', 'stale launch', 'stale native session', 'turn unavailable'].includes(error.message))
      throw refuse(409, error.message);
    throw error;
  }
}

async function consultation(owners, handle, input) {
  const session = owners.service.sessions[handle.launch.name];
  if (!session?.project_lead || !session.project_lead_consultation || session.status !== 'ready'
      || !validId(input?.request_id) || !Number.isFinite(input.deadline) || Date.now() >= input.deadline
      || input.mid_turn || session.follow_update_recovery_stop) throw refuse(409, 'consultation unavailable');
  const result = await submit(owners, handle, {
    id: 'consult-' + digest(input.request_id), account: input.account, pane_generation: input.pane_generation,
    session_instance: input.session_instance, text: input.text, intent: 'ordinary', kind: 'consultation', deadline: input.deadline,
  });
  if (result.disposition !== 'accepted') throw refuse(409, 'consultation unconfirmed');
  return { ok: true, request_id: input.request_id };
}

// A detached runner can outlive this upgrade. Its adapter already bound
// the one-time permission to a scoped tool, call ID and exact active turn.
// Match only the adapter's complete canonical tool label, never shell text.
async function resolveRoutineReview(service, handle) {
  const owners = service.nativeOwners;
  const session = service.sessions[handle.launch.name];
  if (!handle.reviewPending || handle.stopped || !owners.matches(handle, session)
      || session.status !== 'ready' || !require('../../../connectors').manifest(handle.cli)?.nativeAcp) return;
  const state = await owners.command(handle.launch, { op: 'review' });
  const request = state.review;
  if (state.work !== 'blocked' || request?.kind !== 'tool' || typeof request.command !== 'string') return;
  const name = /^Wheelchair tool (wheelchair_[a-z_]+)\(\)$/.exec(request.command)?.[1];
  if (!require('./tools').automaticTool(name, session.permission_mode) || service.sessions[handle.launch.name] !== session
      || session.status !== 'ready' || handle.stopped) return;
  await answer(owners, handle, { ...scope(handle), permission: request.permission, turn: state.turn, decision: 'allow' });
}

async function pump(service, handle) {
  const owners = service.nativeOwners;
  if (handle.buildBinding) {
    const name = handle.launch.name;
    if (service.startingNames.has(name)) return;
    const session = service.sessions[name];
    if (session?.status === 'stopping' && session.comparison_launch === 'starting') {
      if ((await service.stop(name))?.pending) throw Error('native build cancellation pending');
    }
  }
  // An early completion must not pass the cursor while the start response
  // is unresolved. Check even when no new events arrived after a restart.
  const current = service.sessions[handle.launch.name];
  if (current?.native_initial_pending && current.status === 'ready'
      && !await require('./build').recoverRole(service, current)) return;
  let spooled = false;
  await owners.relay(handle.launch, async event => {
    // Persist admission before advancing the event cursor. A crash between
    // provider acceptance and the start response must never resend the role.
    if (handle.buildBinding && ['receipt', 'started', 'settled'].includes(event.type)) {
      const session = service.sessions[handle.launch.name];
      if (session?.comparison_launch === 'starting') await require('./build').recoverRole(service, session);
    }
    if (event.type !== 'settled') return;
    await service.spool('events', { ...completion(handle, event), prepared: true }, { durable: true });
    spooled = true;
  });
  if (spooled) await service.drainSpool('events');
  if (handle.stopped && handle.drained && typeof service.finalizeConfirmedStop === 'function'
      && typeof service.withSessionLock === 'function' && !service.startingNames?.has(handle.launch.name)) {
    await service.withSessionLock(handle.launch.name, async () => {
      const session = service.sessions[handle.launch.name];
      if (!session || session.status === 'stopped' || session.comparison_launch === 'starting'
          || !owners.matches(handle, session)) return;
      await service.finalizeConfirmedStop(session);
    });
  }
  const cursor = handle.confirmedCursor;
  if (handle.reviewPending && (cursor === undefined || cursor !== handle.reviewedCursor)) {
    await resolveRoutineReview(service, handle);
    handle.reviewedCursor = cursor;
  }
}

async function answer(owners, handle, input) {
  if (!validId(input?.permission) || !validId(input.turn) || !['allow', 'deny'].includes(input.decision)
      || input.account !== handle.account || input.session_instance !== handle.launch.instance
      || input.pane_generation !== handle.launch.generation) throw refuse(409, 'stale native decision');
  const id = 'approval-' + digest([handle.launch, input.permission]);
  try {
    const row = await owners.command(handle.launch, { op: 'answer', id, turn: input.turn,
      permission: input.permission, decision: input.decision });
    return { outcome: row.outcome };
  } catch (error) {
    if (['conflicting submit ID', 'stale permission', 'stale turn'].includes(error.message)) throw refuse(409, 'request no longer available');
    throw error;
  }
}

async function interrupt(owners, handle, input) {
  if (!validId(input?.id) || !validId(input.turn) || input.account !== handle.account
      || input.session_instance !== handle.launch.instance || input.pane_generation !== handle.launch.generation) {
    throw refuse(409, 'stale interruption request');
  }
  const row = await owners.command(handle.launch, { op: 'interrupt', id: input.id, turn: input.turn });
  return { id: row.submit, outcome: row.outcome };
}

// The pilot is enabled only in local machine configuration for enrolled
// projects. HTTP clients never select the transport, executable or environment.
// Tool servers see the machine service's environment, without this AI's sign-in variables.
// Only the removed names are logged, never their values.
function serverEnv(adapter, session) {
  const env = { ...process.env };
  const removed = require('../tool-preparation').removedNames(adapter);
  for (const name of removed) delete env[name];
  if (removed.length) console.error(`${session.name}: project tools: removed environment names: ${removed.join(', ')}`);
  return env;
}

async function start(service, session, input, adapter, promptPath, rolePrompt, agentTools) {
  const { name, thread_id: thread, cli, model, effort, account, worktree } = session;
  if (!input.assistant) session.native_project = input.project_dir;
  const policy = require('./selection').required(service, input) ? { required: true } : {};
  const env = Object.fromEntries(['HOME', 'USER', 'LANG', 'XDG_RUNTIME_DIR'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  const tmp = service.tmpCleanup.ensureSessionDir(name);
  const launchEnv = Object.fromEntries(service.launchEnv(session, adapter, null, tmp));
  launchEnv.WHEELCHAIR_SESSION_TOKEN = session.token;
  Object.assign(env, launchEnv);
  const manifest = require('../../../connectors').manifest(cli);
  const program = require('../../../connectors/common').nativeProgram(manifest, service.cliStatus(cli, {}).version);
  const versionString = program.version;
  const unrestrictedCodex = Boolean(adapter.native.pilotLead && session.codex_mode === 'unrestricted');
  const config = { name, thread, role: session.role, restartAttempt: session.restart_attempt,
    ...(Number.isInteger(session.compaction_limit) ? { compaction_limit: session.compaction_limit } : {}),
    planningAttempt: agentTools === 'planning' ? input.attempt_id : undefined,
    restartProject: ['lead', 'project-lead'].includes(agentTools) ? input.project_dir : undefined,
    restartSpecial: ['assistant', 'project-lead'].includes(agentTools) ? agentTools : undefined,
    restartWorkspace: agentTools === 'lead' && session.multi_repo ? require('./selection').workspace(session) : undefined,
    roleDigest: input.idle_start ? digest(rolePrompt) : undefined,
    permissionMode: session.permission_mode, idleStart: !!input.idle_start, cli, model, effort, account, versionString, cwd: worktree, env,
    sandbox: unrestrictedCodex ? 'danger-full-access' : (['worker-write', 'build-worker'].includes(agentTools) ? 'workspace-write' : 'read-only'),
    reviewCommands: Boolean(adapter.native.pilotLead && !unrestrictedCodex && input.role === 'lead'), agentTools,
    instance: session.session_instance, generation: session.pane_generation, version: 1 };
  const accessFacts = {
    role: session.role, cli, permission_mode: session.permission_mode, codex_mode: session.codex_mode,
    assistant: session.assistant, project_lead: session.project_lead, project_lead_helper: session.project_lead_helper,
    project: session.native_project,
  };
  config.commandAccess = require('./selection').commandAccess(service.options, accessFacts) || undefined;
  config.ownAccess = require('./selection').ownAccess(service.options, accessFacts);
  config.coordinatorShell = config.commandAccess === 'full';
  if (config.coordinatorShell) {
    config.reviewCommands = false;
    const { PATH: _path, ...sessionEnv } = launchEnv;
    config.shellEnv = { service: { ...process.env }, session: { ...sessionEnv, WHEELCHAIR_PROGRESS: '1' } };
    if (!adapter.native.pilotLead) config.sandbox = 'read-only';
    if (session.repos) config.buildRepos = Object.keys(session.repos);
  }
  let windowsTools = false, preparedTools, serviceEnv;
  if (config.commandAccess === 'full' && require('../project-mcp').TOOL_ROLES.has(input.role)) {
    const preparation = require('../tool-preparation');
    const prepared = preparedTools = await preparation.prepare(service, { input: { ...input, cli, thread_id: session.thread_id }, session, adapter, worktree, promptPath, rolePrompt });
    const removed = preparation.removedNames(adapter);
    const built = adapter.nativeServers(session, prepared.context, { version: versionString, removed });
    const recorded = preparation.record(service, prepared, { ...built, native: { version: versionString || null } });
    windowsTools = recorded.windowsTools;
    const projectNames = built.loaded.filter(row => Object.hasOwn(prepared.mcp?.servers || {}, row.name)).map(row => row.name);
    const keys = await preparation.keyEnv(service, prepared, projectNames);
    const hasProject = built.loaded.some(row => row.name !== require('../private-secret').PRIVATE_TOOLS_RESERVED);
    let baseEnv = { ...env };
    if (hasProject) {
      serviceEnv = serverEnv(adapter, session);
      baseEnv = { ...serviceEnv, ...env, ...keys };
    }
    const ready = await preparation.ready(service, prepared, recorded.loaded, { baseEnv, timeoutMs: 30000 });
    config.env = { ...baseEnv, ...ready.env };
    Object.assign(config.shellEnv.session, ready.env);
    config.projectToolLines = ready.lines;
    if (built.servers) {
      config.projectServers = built.servers;
      config.projectServerNames = built.names;
      config.projectServerOriginalNames = built.loaded.map(row => row.name);
      if (manifest.nativeAcp) config.startupMs = 25000;
      const bridgeName = require('../folder-tools').RESERVED;
      if (manifest.nativeRefusalRecovery && prepared.projectExtraServers.some(row => row.name === bridgeName)
          && built.loaded.some(row => row.name === bridgeName)) {
        config.longProjectScripts = prepared.scriptRows.filter(row => row.tool.timeout_seconds > 170).map(row => row.name);
      }
    }
  }
  const personalProfile = adapter.native.personalServers;
  if (config.ownAccess === 'full' && personalProfile) {
    const personalTools = require('../personal-tools');
    let personal = await personalTools.readPersonalTools({ profile: personalProfile, home: process.env.HOME || require('node:os').homedir(), accountDir: session.account_dir,
      environment: launchEnv,
      project: input.project_dir, worktree: session.primary_worktree || worktree });
    if (personalProfile.acp) personal = personalTools.acpPersonalTools(personal, personalProfile);
    const project = !personalProfile.acp ? config.projectServers || {} : Object.fromEntries((config.projectServers || []).map(server => [server.name, server]));
    const merged = personalTools.mergePersonalTools(personal, project);
    const names = Object.keys(merged.servers);
    const originals = new Map((config.projectServerNames || []).map((name, i) => [name, config.projectServerOriginalNames?.[i] || name]));
    config.projectServers = names.length ? (!personalProfile.acp ? merged.servers : Object.values(merged.servers)) : undefined;
    config.projectServerNames = names;
    const added = name => merged.servers[name] !== project[name];
    config.projectServerOriginalNames = names.map(name => added(name) ? name : (originals.get(name) || name));
    if (names.length && manifest.nativeAcp) config.startupMs = 25000;
    config.personalServers = names.some(added);
    for (const warning of merged.warnings) console.error(`${session.name}: project tools: ${warning.text}`);
    if (merged.warnings.length) {
      // Per-session problem lines are already reported by the project-tools status path.
      service.updateProjectTools({ ...input, cli, thread_id: session.thread_id }, session, worktree, promptPath, rolePrompt,
        { mcp: null, warnings: [], hash: null }, { warnings: [] }, false, [], [], [],
        [...(preparedTools?.keyedLines || []), ...merged.warnings]);
    }
  }
  // A personal server starts with the same service environment as a project server.
  if (!serviceEnv && (config.personalServers || (config.ownAccess === 'full' && adapter.native.loadsOwnServers)))
    config.env = { ...serverEnv(adapter, session), ...config.env };
  Object.assign(config.env, adapter.native.programEnv);
  if (agentTools === 'lead' && service.options.nativePilotChildren === true
      && service.options.nativePilotPlanning === true) config.agentTools = 'planning-lead';
  if (!adapter.native.pilotLead) {
    config.roleFile = promptPath;
    if (agentTools.endsWith('-reader')) {
      const parent = service.sessions[session.started_by];
      config.sourceSnapshot = await require('./snapshot').pin(session, session.native_project);
      if (service.sessions[session.started_by] !== parent || parent.session_instance !== session.started_by_instance
          || parent.worktree !== session.worktree || parent.branch !== session.branch) throw refuse(409, 'reader parent changed');
    }
    if (config.planningAttempt && !config.coordinatorShell) {
      config.agentTools = 'planning-reader';
      config.planningRevision = session.input_commit;
      if (session.multi_repo) config.planningMembers = session.input_members;
    }
    if (input.assistant) config.specialRole = 'assistant';
    else if (input.project_lead && !input.project_lead_helper) config.specialRole = 'project-lead';
    config.executable = adapter.resolveCli?.() || cli;
  }
  let first = adapter.native.roleInput
    ? adapter.native.roleInput(input, name, rolePrompt)
    : adapter.firstMessage(input, promptPath, name) || (config.roleFile && '[wc:role] Read your supplied role instructions and acknowledge readiness.');
  const documents = service.options.nativePilotDocuments && (adapter.native.pilotLead
    || service.options.nativePilotProviders?.includes(cli));
  if (documents && ['mapper', 'designer'].includes(input.role)
      && (agentTools === input.role || agentTools === input.role + '-docs-reader')
      && service.sessions[session.started_by]?.role === 'lead'
      && service.sessions[session.started_by].worktree === session.worktree) {
    session.native_plan = await require('./documents').launchPlan(service, session, input.resume_plan);
    if (!config.sourceSnapshot) config.agentTools = input.role + '-docs';
    if (!config.commandAccess) first += '\n\nThe CLI is read-only. Use wheelchair_document to commit each document for plan ' + session.native_plan
      + ' with the current full HEAD as base. Use wheelchair_read_document for the base and contents before each write.';
    if (!config.commandAccess && input.role === 'designer') first += ' Return the ordered screen manifest through wheelchair_mockups. Use wheelchair_result only if blocked.';
  }
  if (!config.commandAccess && config.sourceSnapshot) first += '\n\nUse wheelchair_snapshot to inspect committed files at the assigned revision. Start with page 0. Prefix paths with the repository alias in a group. Report unavailable evidence explicitly.'
    + (session.native_plan ? ' Read sources before committing. After committing, use wheelchair_read_document for updated documents.'
      + (input.role === 'mapper' ? ' Report through wheelchair_result.' : '') : ' Return your report as your last answer.');
  if (config.agentTools === 'planning-reader') first += '\n\nRead the saved revision with wheelchair_snapshot. Read paths named in the assignment directly, starting on page 0. In a group, prefix paths with the repository alias.';
  if (!config.commandAccess && config.planningAttempt) first += '\n\nNative planning delivery uses wheelchair_planning_result for the single required card. Supply outcome, summary and report directly. The tool sets task to planning. The checkout is read-only. Do not invoke card.js or write a JSON file.';
  if (documents
      && (['lead', 'planning-lead'].includes(config.agentTools) || (agentTools === 'sub-lead' && session.comparison_launch
        && (!config.coordinatorShell || session.comparison_build.mode === 'comparison')))) {
    session.native_plan = await require('./documents').launchPlan(service, session, input.resume_plan);
    if (agentTools === 'lead') config.agentTools += '-docs';
    if (!config.commandAccess) {
      if (session.native_plan === '@thread') first += '\n\nChoose a fresh kebab-case plan slug. Use wheelchair_read_document on docs/plans/<slug>/IDEA.md to get the current base. Commit IDEA.md first with wheelchair_document. That slug stays assigned to this thread until this round of work ends; a new round needs a new slug. Read each document for its current base before writing.';
      else first += '\n\nUse wheelchair_document for committed plan documents under docs/plans/' + session.native_plan
        + '/ with the current full HEAD as base. Use wheelchair_read_document for the base and contents before each write.';
    }
  }
  const owners = service.nativeOwners;
  if (session.comparison_launch) {
    if (!first || input.idle_start || session.comparison_launch !== 'prepared' || service.sessions[name] || service.cancelledStarts.has(name))
      throw refuse(409, 'build launch changed');
    if (['build-worker', 'verifier'].includes(agentTools) && !adapter.native.pilotLead && !config.coordinatorShell) {
      config.agentTools = 'sandbox-' + session.role;
      config.sandbox = 'read-only';
      config.check = await require('./check').prepare(session, session.native_project,
        service.options.nativePilotSandbox);
      if (session.repos) {
        config.buildRepos = Object.keys(session.repos);
        first += '\n\nEach checkout is under its repository alias: ' + config.buildRepos.join(', ') + '.';
      }
      if (agentTools === 'build-worker') {
        session.native_edit_base = structuredClone(config.check.revision);
        session.native_edit_project = session.native_project;
        first += '\n\nUse wheelchair_edit to commit one text file at a time. Supply the full content and the current base. '
          + 'Your starting base is ' + JSON.stringify(config.check.revision) + '. Each successful edit returns the new commit. '
          + 'Only these edits persist. Use the latest commit for your next edit or report.';
      }
      first += '\n\nRun checks with wheelchair_check. Each command starts from a fresh isolated copy of the pinned commit. '
        + 'No network, host files, previous revisions or installed project dependencies are available. State any gaps in your report.';
    }
    if (agentTools === 'build-worker' || agentTools === 'verifier') {
      const parent = service.sessions[session.started_by];
      if (!parent || parent.session_instance !== session.started_by_instance || !await require('./build').alive(service, parent)
          || service.cancelledStarts.has(name) || service.archiveFenced(thread) || service.sessions[name])
        throw refuse(409, 'build starter unavailable');
      if (!config.commandAccess) {
        if (agentTools === 'verifier') first += '\n\nReturn the complete verification report as your final answer for this pinned revision. Do not post a card.';
        else if (session.repos) {
          config.buildRepos = Object.keys(session.repos);
          first += '\n\nUse ' + (config.check ? 'wheelchair_edit' : 'wheelchair_git_commit')
            + ' with a repository alias and paths relative to that checkout. ' +
            'Submit wheelchair_build_result with every member HEAD in commits and the committed report as alias:path. ' +
            'Use wheelchair_result only if blocked.';
        } else first += '\n\nSubmit the committed report through wheelchair_build_result with your assigned task, summary, Git commit and report path. Use wheelchair_result only if blocked.';
      }
    }
    if (agentTools === 'sub-lead' && (!config.coordinatorShell || session.comparison_build.mode === 'comparison')) {
      config.agentTools = 'build-lead';
      if (service.options.nativePilotBuildMerges === true && session.comparison_build.mode === 'comparison') {
        config.agentTools = 'build-integrator';
        if (session.repos) config.buildRepos = Object.keys(session.repos);
        if (!config.commandAccess) first += '\n\nRead the accepted report with wheelchair_worker_report starting at page 0. Review all pages before merging. Use wheelchair_worker_merge with its exact commit for each repository. After stopping the worker use wheelchair_worker_cleanup.';
      }
      if (session.native_plan) config.agentTools += '-docs';
      if (!config.commandAccess) first += '\n\nUse wheelchair_build_progress to publish the complete task list before starting workers with wheelchair_worker_start. Use wheelchair_verification_open to pin the revision, then wheelchair_verifier_start for each selected slot.';
    }
    if (session.comparison_build.mode === 'comparison' && service.options.nativePilotBuildMerges === true && ['worker', 'sub-lead'].includes(session.role))
      session.native_merge_branch = session.branch;
    config.buildBinding = require('./build').binding(session);
    if (!config.buildBinding) throw refuse(409, 'missing build binding');
    if (session.recovery_replaces) {
      config.verifierGate = require('../verifier-launch-gate').gatePath(service.stateDir, session);
      session.verifier_replacement = { launch: 'prepared', stop: null };
    }
  }
  if (!session.comparison_launch && agentTools === 'verifier' && !adapter.native.pilotLead && !config.coordinatorShell
      && session.created_worktree && require('./check').enabled(service.options.nativePilotSandbox)) {
    config.agentTools = 'sandbox-verifier';
    config.standaloneVerifier = true;
    config.sandbox = 'read-only';
    config.check = await require('./check').prepare(session, session.native_project, service.options.nativePilotSandbox);
    if (session.repos) {
      config.buildRepos = Object.keys(session.repos);
      first += '\n\nEach checkout is under its repository alias: ' + config.buildRepos.join(', ') + '.';
    }
    first += '\n\nRun checks with wheelchair_check. Each command starts from a fresh isolated copy of the pinned commit. '
      + 'No network, host files, previous revisions or installed project dependencies are available. State any gaps in your report.';
  }
  if (session.native_plan) {
    config.documentPlan = session.native_plan;
    if (session.role === 'lead' && service.options.nativePilotDocuments === '@thread') config.documentThread = true;
    config.documentBinding = require('./documents').binding(session);
    if (!config.commandAccess && session.multi_repo) first += '\nUse the HEAD and relative document paths of the primary repository ' + session.multi_repo.primary + '.';
  }
  if (config.coordinatorShell && (session.role === 'verifier' || config.planningAttempt)) {
    const { commandAsync } = require('../../service');
    const head = async cwd => {
      const result = await commandAsync('git', ['rev-parse', '--verify', 'HEAD^{commit}'], { cwd, timeout: 5000 });
      const revision = result.stdout.trim();
      if (!result.ok || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision)) throw refuse(409, 'native checkout revision unavailable');
      return revision;
    };
    session.native_pin = session.repos
      ? Object.fromEntries(await Promise.all(Object.entries(session.repos)
        .map(async ([alias, member]) => [alias, await head(member.worktree)])))
      : await head(worktree);
  }
  if (config.commandAccess) {
    config.sessionInstructions = describeSession(config);
    if (first) first += config.sessionInstructions;
  } else if (manifest?.nativeRefusalRecovery && first && !input.idle_start) {
    const agyTools = config.agentTools
      ? require('./tools').available(config.agentTools, config.buildRepos, config.coordinatorShell, config.commandAccess).map(t => t.name) : [];
    first += nativeToolSteering(agyTools, manifest.displayName);
  }
  // Reject incompatible CLI configurations before a durable launch reservation.
  // Once published, a missing runner cannot prove the command never ran.
  const { refusal, machineName } = require('./owners');
  if (program.problem) {
    const text = program.problem === 'too_old'
      ? `${manifest.displayName} on ${machineName()} is ${program.version}. Agents need ${program.minimum} or newer.`
      : `Wheelchair does not support ${manifest.displayName} ${program.version} yet. Update Wheelchair`;
    throw refusal(422, text, 'native_program');
  }
  try { adapter.native(config); }
  catch { throw refusal(422, `${manifest.displayName} could not use these settings. Check the model for this role in Settings.`, 'native_settings'); }
  if (config.buildBinding) {
    Object.assign(session, { transport: 'native', native_runtime: { version: 1, ...policy }, comparison_launch: 'starting' });
    service.sessions[name] = session;
    await service.persistSessions();
    if (config.verifierGate) await service.verifierReplacement().enter(service.verifierLaunchIdentity(session));
  }
  let state;
  try { state = await owners.start(config, session); }
  catch (error) {
    // A replacement verifier's receipt is settled by its own gate.
    if (config.buildBinding && !session.recovery_replaces && error.agent_reason === true && error.status === 422) {
      await require('./build').cancelStart(service, session);
      if (session.comparison_launch !== 'cancelled') throw Error('native startup unconfirmed');
    }
    throw error;
  }
  const handle = owners.owner(config);
  if (service.cancelledStarts.has(name) || service.archiveFenced(thread)
      || (config.buildBinding && (state.buildBinding !== config.buildBinding || service.sessions[name] !== session
        || service.closingThreads?.has(thread) || service.archivingThreads?.has(thread) || service.archivedThreads?.has(thread)))
      || service.isRetiredStart(name, thread, session.restart_attempt || input.dispatch_attempt_id || input.attempt_id)) {
    await owners.stop(handle.launch);
    throw refuse(409, 'launch cancelled');
  }
  if (windowsTools) service.win?.afterLaunch(session);
  Object.assign(session, { status: 'ready', transport: 'native', native_runtime: {
    version: state.version, capabilities: state.capabilities, versionString, ...policy,
  }, ...adapter.nativeIdentity(state.conversation) });
  // Kept with the launch, so a lead started before rounds existed never claims it.
  if (session.role === 'lead' && !input.assistant && !input.project_lead) session.round_capable = true;
  if (input.project_lead && config.agentTools === 'project-lead') {
    session.project_lead_consultation = true;
    if (input.prompt_role === 'project-lead') session.follow_update_protocol = 2;
  }
  if (first && !input.idle_start && !config.buildBinding) session.native_initial_pending = true;
  service.sessions[name] = session;
  await service.persistSessions();
  if (first && !input.idle_start) {
    const result = await submit(owners, handle, { ...scope(handle), id: 'role-' + session.session_instance,
      text: first, intent: 'ordinary', kind: 'initialize' }, 20000, true);
    if (result.disposition !== 'accepted') throw refuse(503, 'native role input unconfirmed');
    if (config.planningAttempt && service.isRetiredStart(name, thread, config.planningAttempt)) {
      await owners.stop(handle.launch);
      throw refuse(409, 'planning start retired');
    }
    if (service.sessions[name] !== session || session.status !== 'ready' || service.cancelledStarts.has(name)
        || !owners.matches(handle, session) || service.archiveFenced(thread)) throw refuse(409, 'native launch changed');
    service.confirmNativeLaunch(session);
    delete session.native_initial_pending;
    session.native_initial = { submit_id: result.id, turn_id: result.turn_id };
    await service.persistSessions();
  }
  return session;
}

module.exports = { deliveryId, start, status, receipt, finalizeReceipt, submit, reportNotice, consultation, pump, interrupt, answer, completion, agyToolSteering, nativeToolSteering };

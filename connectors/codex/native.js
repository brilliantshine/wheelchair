'use strict';

const { nativeProgramSupported } = require('../common');
const { available, refusal, unknown, sessionStartTool } = require('../../machine/lib/native/tools');

// App Server pilot. Ordinary launches stay on their existing
// transport until the machine has verified tool and permission parity.
module.exports = function native(config) {
  const { model, effort, cwd, conversation, versionString } = config;
  if (!nativeProgramSupported(require('./manifest'), versionString)) throw Error('unsupported App Server version');
  const worker = config.agentTools === 'worker-write' || (config.agentTools === 'build-worker'
    && config.role === 'worker' && !!config.buildBinding);
  const unrestricted = config.sandbox === 'danger-full-access' && !config.reviewCommands;
  const writable = config.sandbox === 'workspace-write' && worker
    && !config.reviewCommands && !conversation;
  const readOnly = config.sandbox === 'read-only' && !['worker-write', 'build-worker'].includes(config.agentTools);
  if (!model || !cwd || (!writable && !readOnly && !unrestricted)) throw Error('unsupported launch configuration');
  const requests = new Map();
  const approvals = new Map();
  const seen = new Set();
  const helpers = new Map();
  let leadEnded = false;
  function stopHelpers(send) {
    for (const [threadId, turnId] of helpers) {
      send({ id: ++next, method: 'turn/interrupt', params: { threadId, turnId } });
    }
    helpers.clear();
  }
  let finalAnswer;
  let next = 0, thread, active, inFlight = 0;
  const tools = config.agentTools
    ? available(config.agentTools, config.buildRepos, config.coordinatorShell, config.commandAccess).filter(t => t.name !== 'wheelchair_read_context').map(spec => ({ ...spec, type: 'function' })) : [];
  let resumeAttempts = 0;
  function openThread() {
    return rpc(conversation ? 'thread/resume' : 'thread/start', {
      ...(tools.length && !conversation ? { dynamicTools: tools } : {}),
      ...(writable || config.projectServers || Number.isInteger(config.compaction_limit) ? { config: {
        ...(writable ? { sandbox_workspace_write: { network_access: false, exclude_tmpdir_env_var: true, exclude_slash_tmp: true, writable_roots: [] } } : {}),
        ...(config.projectServers ? { mcp_servers: config.projectServers } : {}),
        ...(Number.isInteger(config.compaction_limit) ? { model_auto_compact_token_limit: config.compaction_limit } : {}),
      } } : {}),
      cwd, model, sandbox: config.sandbox, approvalPolicy: config.reviewCommands ? 'on-request' : 'never',
      ...(conversation ? { threadId: conversation } : {}),
    });
  }
  function rpc(method, params, operation = {}) {
    const id = ++next;
    requests.set(id, { method, ...operation });
    return { id, method, params };
  }

  return {
    versionString, reportsText: true, capabilities: ['submit', 'steer', 'interrupt', ...(config.reviewCommands ? ['answer'] : [])],
    review(permission) {
      const entry = approvals.get(permission);
      return entry && !entry.submit ? entry.review : null;
    },
    argv: ['codex', 'app-server'],
    manualArgv: writable ? undefined : () => ['codex', ...(unrestricted ? ['--dangerously-bypass-approvals-and-sandbox'] : ['--sandbox', 'read-only', '--ask-for-approval', 'never']), '--model', model, 'resume', thread],
    start(send) {
      send(rpc('initialize', { clientInfo: { name: 'wheelchair', version: '1.0.0' },
        ...(tools.length ? { capabilities: { experimentalApi: true } } : {}) }));
    },
    encode({ op, id, text, turn, permission, decision }) {
      if (op === 'answer') {
        const entry = approvals.get(permission);
        if (!entry || entry.submit || turn !== entry.turn || active !== turn) throw Error('stale permission');
        entry.submit = id;
        return { id: entry.id, result: { decision: decision === 'allow' ? 'accept' : 'decline' } };
      }
      const input = [{ type: 'text', text }];
      const task = { submit: id, turn };
      if (op === 'submit') return rpc('turn/start', { threadId: thread, input, ...(effort ? { effort } : {}) }, task);
      if (op === 'steer') return rpc('turn/steer', { threadId: thread, expectedTurnId: turn, input }, task);
      if (op === 'interrupt') return rpc('turn/interrupt', { threadId: thread, turnId: turn }, task);
      throw Error('unsupported command');
    },
    isProviderEvent({ id, method, params }) {
      // Methodless RPC replies acknowledge our requests. App Server also
      // publishes our input as userMessage item/started and item/completed.
      if (id != null && !method) return false;
      return !(['item/started', 'item/completed'].includes(method) && params?.item?.type === 'userMessage');
    },
    receive({ id, method, params, result, error }, send, emit, agentTool) {
      if (method) {
        if (id != null) {
          if (method === 'item/tool/call' && tools.length) {
            const toContentItems = value => (value && typeof value === 'object' && Array.isArray(value.content))
              ? value.content.map(item => item.type === 'image'
                ? { type: 'inputImage', imageUrl: `data:${item.mimeType};base64,${item.data}` }
                : { type: 'inputText', text: item.text })
              : [{ type: 'inputText', text: value }];
            const reply = (success, value) => send({ id, result: { success, contentItems: toContentItems(value) } });
            const args = params?.arguments;
            if (!agentTool || inFlight >= 4 || !active || params?.turnId !== active || params.threadId !== thread
                || params.namespace != null || !tools.some(t => t.name === params.tool)) {
              const reason = inFlight >= 4 ? 'The tool is busy. Try again later.' : !active || params?.turnId !== active ? 'The tool turn is inactive.' : 'The tool is unavailable.';
              return reply(true, refusal(reason));
            }
            inFlight++;
            return agentTool(active, params.callId, params.tool, args).then(value => {
              if (active === params.turnId) reply(true, value);
              else reply(true, unknown(sessionStartTool(params.tool)));
            }, () => reply(false, 'Wheelchair could not confirm this operation. Check history before repeating it.'))
              .finally(() => { inFlight--; });
          }
          if (method === 'item/commandExecution/requestApproval') {
            if (seen.has(id)) return;
            seen.add(id);
            // Only plain, complete command requests support one-time consent.
            const valid = config.reviewCommands && params?.threadId === thread && active && params.turnId === active
              && (params.kind ?? 'command') === 'command' && !params.networkApprovalContext
              && !params.environmentId && !params.additionalPermissions
              && typeof params.command === 'string' && params.command.trim() && params.command.length <= 8192
              && typeof params.cwd === 'string' && params.cwd === cwd && approvals.size < 8
              && !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(params.command + params.cwd);
            if (!valid) return send({ id, result: { decision: 'decline' } });
            const permission = require('node:crypto').randomUUID();
            approvals.set(permission, { id, turn: active, review: { command: params.command, cwd: params.cwd } });
            emit({ type: 'permission', turn: active, permission });
            return;
          }
          // Never grant an unhandled request, including a new permission type.
          send({ id, error: { code: -32601, message: 'Unsupported request' } });
          return;
        }
        if (thread && params?.threadId && params.threadId !== thread) {
          if (method === 'turn/started' && params.turn?.id) {
            helpers.set(params.threadId, params.turn.id);
            if (leadEnded) stopHelpers(send);
          } else if (method === 'turn/completed' && helpers.get(params.threadId) === params.turn?.id) {
            helpers.delete(params.threadId);
          }
          return;
        }
        if (!thread || params?.threadId !== thread) return;
        if (method === 'serverRequest/resolved') {
          for (const [permission, entry] of approvals) {
            if (entry.id !== params.requestId) continue;
            approvals.delete(permission);
            if (entry.submit) emit({ type: 'receipt', submit: entry.submit, turn: entry.turn, outcome: 'accepted' });
            else emit({ type: 'withdrawn', turn: entry.turn, permission });
          }
        }
        if ((method === 'item/started' || method === 'item/completed') && params.item?.type === 'commandExecution'
            && params.turnId === active && typeof params.item.id === 'string') {
          emit({ type: method === 'item/started' ? 'command_started' : 'command_finished', turn: active,
            item: require('node:crypto').createHash('sha256').update(params.item.id).digest('hex') });
        }
        if (method === 'item/completed' && params.item?.type === 'agentMessage' && typeof params.item.text === 'string') {
          if (active && params.turnId === active) agentTool?.text?.(active, params.item.text);
          if (config.saveReport && active && params.turnId === active && params.item.phase === 'final_answer') {
            finalAnswer = params.item.text.trim();
          }
          emit({ type: 'message', turn: params.turnId, item: params.item.id,
            digest: require('node:crypto').createHash('sha256').update(params.item.text.trim()).digest('hex') });
        }
        if (method === 'turn/started') {
          leadEnded = false;
          if (active !== params.turn.id) finalAnswer = undefined;
          active = params.turn.id;
          emit({ type: 'started', turn: active });
        }
        if (method === 'turn/completed') {
          let report;
          if (active === params.turn.id) {
            leadEnded = true;
            stopHelpers(send);
            if (config.saveReport && params.turn.status === 'completed') report = config.saveReport(active, finalAnswer);
            finalAnswer = undefined;
            active = null;
            approvals.clear();
          }
          const status = params.turn.status;
          if (!['completed', 'failed', 'interrupted'].includes(status)) throw Error('unknown completion');
          const code = params.turn.error?.codexErrorInfo;
          const limit = status === 'failed' && ['usageLimitExceeded', 'rateLimitExceeded', 'sessionBudgetExceeded',
            'apiKeySpendLimitExceeded', 'projectSpendLimitExceeded', 'organizationSpendLimitExceeded',
            'gatewaySpendLimitExceeded'].includes(code);
          const missingReport = config.saveReport && status === 'completed' && !report;
          emit({ type: 'settled', turn: params.turn.id, status: missingReport ? 'failed' : status,
            ...(missingReport ? { missingReport: true } : {}), ...(report ? { report } : {}), ...(limit ? { limited: true } : {}) });
        }
        return;
      }
      const request = requests.get(id);
      if (!request) return;
      requests.delete(id);
      if (request.method === 'initialize') {
        if (error || !result) throw Error('initialization refused');
        send({ method: 'initialized' });
        send(openThread());
      } else if (request.method.startsWith('thread/')) {
        // The TUI can leave a short-lived writer lease after clean exit.
        // Retry only that explicit refusal, never a user or tool operation.
        if (conversation && config.returning && error?.message === 'thread ' + conversation + ' already has an active writer'
            && resumeAttempts++ < 23) {
          return require('node:timers/promises').setTimeout(Math.min(4000, 250 * 2 ** resumeAttempts))
            .then(() => send(openThread()));
        }
        thread = result?.thread?.id;
        if (error || !thread || (conversation && thread !== conversation)) throw Error('unexpected thread');
        if (result.model !== model) throw Object.assign(Error('unexpected thread model'), { code: 'NATIVE_MODEL_UNVERIFIED' });
        if (writable) {
          const policy = result.sandbox;
          if (result.cwd !== cwd || result.approvalPolicy !== 'never' || policy?.type !== 'workspaceWrite'
              || policy.networkAccess !== false || policy.excludeTmpdirEnvVar !== true || policy.excludeSlashTmp !== true
              || !Array.isArray(policy.writableRoots) || policy.writableRoots.length) throw Error('unexpected worker permissions');
        }
        if (unrestricted && result.sandbox && (result.sandbox.type !== 'dangerFullAccess' || (result.approvalPolicy && result.approvalPolicy !== 'never'))) {
          throw Error('unexpected unrestricted permissions');
        }
        emit({ type: 'ready', conversation: thread, model });
      } else {
        const turn = request.method === 'turn/start' ? result?.turn?.id
          : request.method === 'turn/steer' ? result?.turnId : request.turn;
        const accepted = !error && result && turn && (!request.turn || turn === request.turn);
        if (request.method === 'turn/interrupt' && accepted && active === request.turn) {
          leadEnded = true;
          stopHelpers(send);
        }
        const refused = request.method === 'turn/steer' && error?.code === -32600;
        emit({ type: 'receipt', submit: request.submit, turn, outcome: refused ? 'refused' : accepted ? 'accepted' : 'uncertain' });
      }
    },
  };
};

module.exports.pilotLead = true;
// Codex reads the person's own tool server file itself.
module.exports.loadsOwnServers = true;

module.exports.scoutHelper = 'spawn_agent';

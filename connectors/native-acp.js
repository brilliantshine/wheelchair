'use strict';

// A session/update has no prompt ID. Never issue overlapping requests or
// treat a chunk, a tool request, or a cancellation write as completion.
module.exports = function acp(config, cli, manifest, ownTools, options = {}) {
  const run = require('./native-stream')(config, manifest);
  if (config.effort) throw Error('ACP effort not verified');
  const unverified = (message = 'unverified ACP model') =>
    Object.assign(Error(message), { code: 'NATIVE_MODEL_UNVERIFIED' });
  const approvals = new Map();
  const calls = new Map();
  const tools = run.tools;
  const fingerprint = tool => require('node:crypto').createHash('sha256')
    .update(JSON.stringify([tool?.args, tool?.rawInput])).digest('hex');
  function scopedTool(tool) {
    if (cli === 'kimi') {
      const title = tool?.title;
      const personal = [...(config.projectServerNames || [])].sort((a, b) => b.length - a.length)
        .find(name => name !== 'wheelchair' && typeof title === 'string' && title.startsWith(`mcp__${name}__`));
      return ownTools.find(name => title === name)
        || tools.find(name => title === 'mcp__wheelchair__' + name)
        || (personal && title.length > `mcp__${personal}__`.length && `project:${personal}`);
    }
    const args = tool?.args;
    if (ownTools.includes(tool?.name) && args && typeof args === 'object' && !Array.isArray(args)
        && JSON.stringify(args) === JSON.stringify(tool.rawInput)) return tool.name;
    if (tool?.name === 'call_mcp_tool' && args && typeof args === 'object' && !Array.isArray(args)
        && cli === 'agy' && typeof args.ServerName === 'string' && (config.projectServerNames || []).some(name => name !== 'wheelchair' && (args.ServerName === name || (args.ServerName.startsWith(name + '_') && /^[0-9a-f]{8}$/.test(args.ServerName.slice(name.length + 1)))))
        && typeof args.ToolName === 'string' && args.ToolName.length > 0
        && JSON.stringify(args) === JSON.stringify(tool.rawInput)) return `project:${args.ServerName}.${args.ToolName}`;
    if (tool?.name !== 'call_mcp_tool' || !args || args.ServerName !== 'wheelchair'
        || !tools.includes(args.ToolName) || JSON.stringify(args) !== JSON.stringify(tool.rawInput)
        || (['wheelchair_session_list', 'wheelchair_session_history'].includes(args.ToolName) && !['{}', 'null', '"{}"'].includes(JSON.stringify(args.Arguments)))) return;
    return args.ToolName;
  }
  const refusalRecovery = Boolean(require('./index').manifest(cli)?.nativeRefusalRecovery);
  function refusalLabel(tool, scopedName) {
    if (scopedName) return scopedName;
    const args = tool?.args;
    const raw = cli === 'agy' && tool?.name === 'call_mcp_tool' && args && typeof args === 'object' && !Array.isArray(args)
      ? (typeof args.ServerName === 'string' && typeof args.ToolName === 'string' ? `${args.ServerName}.${args.ToolName}` : '') : typeof tool?.name === 'string' ? tool.name.trim() : ''; 
    return /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(raw) ? raw : 'a tool';
  }
  let next = 0, request, sid, active, cancellation, refusal = null, text = '', used, refused = false;
  let compactTimer, compactGrace;
  const compactTimeoutMs = 90000, compactGraceMs = 1000;
  const cancelPacket = () => ({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: sid } });
  function finishCompact(emit) {
    if (!active?.compacting) return;
    clearTimeout(compactTimer);
    clearTimeout(compactGrace);
    if (cancellation) run.receipt(emit, cancellation);
    active = null;
    cancellation = null;
    run.end(emit, 'completed');
  }
  const steering = new Map();
  const capabilities = ['submit', 'interrupt', ...(run.server ? ['answer'] : [])];
  const rpc = (method, params) => ({ jsonrpc: '2.0', method, params, id: ++next });
  function init(send, method, params) {
    request = rpc(method, params);
    send(request);
  }
  function ready(emit) { emit({ type: 'ready', conversation: sid }); }
  return {
    versionString: run.versionString, capabilities, argv: [config.executable || cli, 'acp'],
    start(send) {
      init(send, 'initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'wheelchair', version: '1' } });
    },
    review(permission) {
      const entry = approvals.get(permission);
      return entry && { kind: 'tool', command: (ownTools.includes(entry.name) ? 'Tool ' : 'Wheelchair tool ') + entry.name + '()', cwd: config.cwd };
    },
    encode({ op, id, text, permission, decision, turn }) {
      if (op === 'answer') {
        const entry = approvals.get(permission);
        if (!entry || !turn || turn !== run.turn) throw Error('stale permission');
        approvals.delete(permission);
        if (decision !== 'allow') refused = true;
        if (refusalRecovery && decision !== 'allow') refusal = { tool: refusalLabel(null, entry.name), declined: true };
        const outcome = decision === 'allow' ? { outcome: 'selected', optionId: entry.optionId } : { outcome: 'cancelled' };
        entry.submit = id;
        return { jsonrpc: '2.0', id: entry.id, result: { outcome } };
      }
      if (op === 'interrupt') {
        cancellation = id;
        if (active?.compacting) active.cancelSent = true;
        return cancelPacket();
      }
      if (op === 'steer') {
        if (!active || !capabilities.includes('report_steer')) throw Error('steering unavailable');
        const packet = rpc('_session/steering', { sessionId: sid, prompt: [{ type: 'text', text }] });
        steering.set(packet.id, { submit: id, turn });
        return packet;
      }
      if (active) throw Error('session busy');
      refusal = null;
      refused = false;
      const packet = rpc('session/prompt', { sessionId: sid, prompt: [{ type: 'text', text }] });
      active = { submit: id, id: packet.id };
      return packet;
    },
    isProviderEvent({ id, method, params }) {
      // Methodless replies are responses to our RPCs. A session/update with
      // user_message_chunk just replays client input.
      if (id != null && !method) return false;
      return !(method === 'session/update' && params?.update?.sessionUpdate === 'user_message_chunk');
    },
    receive(event, send, emit) {
      const { id, method, params, result, error } = event;
      if (method) {
        if (method === 'session/update' && params?.sessionId === sid && params.update?.sessionUpdate === 'usage_update'
            && Number.isFinite(params.update.used)) used = params.update.used;
        if (active?.compacting) {
          if (id != null) send({ jsonrpc: '2.0', id, ...(method === 'session/request_permission'
            ? { result: { outcome: { outcome: 'cancelled' } } }
            : { error: { code: -32601, message: 'Unsupported client request' } }) });
          return;
        }
        if (id != null) {
          const tool = params?.toolCall;
          const name = cli === 'kimi' ? calls.get(tool?.toolCallId)?.name : scopedTool(tool);
          const options = Array.isArray(params?.options) ? params.options : [];
          const option = options.find(o => o?.kind === 'allow_once');
          if (method === 'session/request_permission' && (run.server || config.projectServerNames?.length) && run.turn && params.sessionId === sid
              && name && typeof option?.optionId === 'string' && option.optionId
              && options.filter(o => o?.optionId === option.optionId).length === 1
              && (cli !== 'agy' || options.filter(o => o?.kind === 'allow_once').length === 1)
              && calls.get(tool.toolCallId)?.name === name
              && calls.get(tool.toolCallId).input === fingerprint(tool) && !calls.get(tool.toolCallId).asked && approvals.size < 8) {
            const permission = require('node:crypto').randomUUID();
            const entry = calls.get(tool.toolCallId);
            Object.assign(entry, { id, optionId: option.optionId, asked: true });
            if (name.startsWith('project:') || require('../machine/lib/native/tools').automaticTool(name, config.permissionMode)) {
              send({ jsonrpc: '2.0', id, result: { outcome: { outcome: 'selected', optionId: option.optionId } } });
              return;
            }
            approvals.set(permission, entry);
            emit({ type: 'permission', turn: run.turn, permission });
            return;
          }
          if (method === 'session/request_permission' && active && params?.sessionId === sid) refused = true;
          if (method === 'session/request_permission' && refusalRecovery && active && params?.sessionId === sid) {
            if (text) {
              if (!run.turn) {
                run.begin(emit);
                run.receipt(emit, active.submit);
              }
              run.message(emit, text, true);
              text = '';
            }
            refusal = { tool: refusalLabel(tool), declined: false };
          }
          send({ jsonrpc: '2.0', id, ...(method === 'session/request_permission'
            ? { result: { outcome: { outcome: 'cancelled' } } }
            : { error: { code: -32601, message: 'Unsupported client request' } }) });
        }
        if (method !== 'session/update' || !active || params.sessionId !== sid) return;
        const update = params.update;
        if (update.sessionUpdate === 'tool_call' && update.toolCallId && !calls.has(update.toolCallId) && calls.size < 128) {
          calls.set(update.toolCallId, { name: scopedTool(update), input: fingerprint(update) });
        }
        if (update.sessionUpdate === 'tool_call_update') {
          const entry = calls.get(update.toolCallId);
          if (entry?.submit) {
            run.receipt(emit, entry.submit);
            delete entry.submit;
          }
          if (['completed', 'failed'].includes(update.status)) calls.delete(update.toolCallId);
        }
        if (!['agent_message_chunk', 'agent_thought_chunk', 'tool_call'].includes(update.sessionUpdate)) return;
        if (!run.turn) {
          run.begin(emit);
          run.receipt(emit, active.submit);
        }
        // Text before a tool call belongs to the assistant's previous step.
        // Keep it as separate evidence without treating it as a turn boundary.
        if (update.sessionUpdate === 'tool_call' && text) {
          run.message(emit, text, true);
          text = '';
        }
        if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
          if (refusal && update.content.text.trim()) refusal = null;
          text += update.content.text;
          if (text.length > 1048576) throw Error('oversized ACP response');
        }
        return;
      }
      if (request && id === request.id) {
        const stage = request.method;
        request = null;
        if ((error || !result) && ['session/set_model', 'session/set_config_option'].includes(stage)) throw unverified();
        if (error || !result) throw Error('ACP startup failed');
        if (stage === 'initialize') {
          if (result.protocolVersion !== 1) throw Error('unsupported ACP version');
          if (cli === 'kimi' && result._meta?.steering?.supported === true) capabilities.push('report_steer');
          const resume = config.conversation;
          return init(send, resume ? 'session/load' : 'session/new', {
            cwd: config.cwd, mcpServers: [...(run.server ? [{ name: 'wheelchair', ...run.server, env: [] }] : []), ...config.projectServers || []], ...(resume ? { sessionId: resume } : {}),
          });
        }
        if (stage === 'session/set_model') return ready(emit);
        // Kimi reports the configured model as a select option. Require the
        // updated option in the reply before admitting the first turn.
        const choices = Array.isArray(result.configOptions)
          ? result.configOptions.filter(option => option?.category === 'model') : [];
        const choice = choices[0];
        if (stage === 'session/set_config_option') {
          if (choices.length !== 1 || choice.type !== 'select' || choice.id !== 'model'
              || choice.currentValue !== config.model) throw unverified('unverified ACP model change');
          return ready(emit);
        }
        sid = result.sessionId || config.conversation;
        if (!sid || config.conversation && config.conversation !== sid) throw Error('unexpected ACP session');
        if (cli === 'kimi' && config.model && choices.length) {
          if (choices.length !== 1 || choice.id !== 'model' || choice.type !== 'select'
              || !Array.isArray(choice.options) || !choice.options.some(item => item.value === config.model))
            throw unverified();
          if (choice.currentValue === config.model) return ready(emit);
          return init(send, 'session/set_config_option', { sessionId: sid, configId: choice.id, value: config.model });
        }
        if (config.model && result.models?.currentModelId !== config.model) {
          if (!result.models?.availableModels?.some(m => m.modelId === config.model)) throw unverified();
          return init(send, 'session/set_model', { sessionId: sid, modelId: config.model });
        }
        return ready(emit);
      }
      if (steering.has(id)) {
        const entry = steering.get(id);
        steering.delete(id);
        if (error?.code === -32601 && capabilities.includes('report_steer')) capabilities.splice(capabilities.indexOf('report_steer'), 1);
        const outcome = !error && result?.outcome === 'injected' ? 'accepted'
          : (!error && result?.outcome === 'promptRequired' && result?.reason === 'noRunningTurn')
            || [-32600, -32601, -32602].includes(error?.code) ? 'refused' : 'uncertain';
        run.receipt(emit, entry.submit, outcome, entry.turn);
        return;
      }
      if (!active || id !== active.id) return;
      if (active.compacting) return finishCompact(emit);
      const { submit } = active;
      const promptRefusal = refusalRecovery ? refusal : null;
      active = null;
      refusal = null;
      for (const entry of calls.values()) if (entry.submit) run.receipt(emit, entry.submit);
      approvals.clear();
      calls.clear();
      if (error && !run.turn) {
        if (cli === 'kimi' && error.data?.code === 'turn.agent_busy') return run.receipt(emit, submit, 'refused');
        throw Error('unconfirmed ACP operation');
      }
      if (!error && typeof result?.stopReason !== 'string') throw Error('missing ACP stop reason');
      if (!run.turn) {
        run.begin(emit);
        run.receipt(emit, submit);
      }
      const cancelled = result?.stopReason === 'cancelled';
      const requestedCancel = Boolean(cancellation && cancelled);
      if (requestedCancel) run.receipt(emit, cancellation);
      run.message(emit, text);
      const refusalEnded = Boolean(!error && promptRefusal && (result?.stopReason === 'end_turn' || (cancelled && !cancellation)));
      const status = requestedCancel ? 'interrupted' : (!error && result?.stopReason === 'end_turn') || refusalEnded ? 'completed' : 'failed';
      if (options.compactAtTurnEnd && status === 'completed' && !cancellation && !refused && !promptRefusal
          && !config.saveReport && Number.isInteger(config.compaction_limit) && config.compaction_limit > 0
          && Number.isFinite(used) && used >= config.compaction_limit) {
        const packet = rpc('session/prompt', { sessionId: sid, prompt: [{ type: 'text', text: '/compact' }] });
        active = { id: packet.id, compacting: true, cancelSent: false };
        text = '';
        compactTimer = setTimeout(() => {
          if (!active?.compacting) return;
          if (!active.cancelSent) { active.cancelSent = true; send(cancelPacket()); }
          compactGrace = setTimeout(() => finishCompact(emit), compactGraceMs);
          compactGrace.unref();
        }, compactTimeoutMs);
        compactTimer.unref();
        send(packet);
        return;
      }
      run.end(emit, status, refusalEnded ? { refusal: promptRefusal } : undefined);
      cancellation = null;
      text = '';
    },
  };
};

// ACP has no system prompt file argument. The restricted tool profile can
// read the current handoff, but cannot open arbitrary machine paths.
module.exports.roleInput = function roleInput(input, name, rolePrompt) {
  if (typeof rolePrompt !== 'string' || !rolePrompt.trim()) throw Error('missing native role instructions');
  return `[wc:role] Role: ${input.role}\nSession: ${name}\n\n${rolePrompt}\n\n${input.brief || input.first_message || ''}`;
};

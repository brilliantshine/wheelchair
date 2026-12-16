'use strict';

// A session/update has no prompt ID. Never issue overlapping requests or
// treat a chunk, a tool request, or a cancellation write as completion.
module.exports = function acp(config, cli, versionString) {
  const run = require('./native-stream')(config, versionString);
  let next = 0, request, sid, active, cancellation, text = '';
  const rpc = (method, params) => ({ jsonrpc: '2.0', method, params, id: ++next });
  function init(send, method, params) {
    request = rpc(method, params);
    send(request);
  }
  function ready(emit) { emit({ type: 'ready', conversation: sid }); }
  return {
    versionString, capabilities: ['submit', 'interrupt'], argv: [cli, 'acp'],
    start(send) {
      init(send, 'initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'wheelchair', version: '1' } });
    },
    encode({ op, id, text }) {
      if (op === 'interrupt') {
        cancellation = id;
        return { jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: sid } };
      }
      if (active) throw Error('session busy');
      const packet = rpc('session/prompt', { sessionId: sid, prompt: [{ type: 'text', text }] });
      active = { submit: id, id: packet.id };
      return packet;
    },
    receive(event, send, emit) {
      const { id, method, params, result, error } = event;
      if (method) {
        if (id != null) {
          send({ jsonrpc: '2.0', id, ...(method === 'session/request_permission'
            ? { result: { outcome: { outcome: 'cancelled' } } }
            : { error: { code: -32601, message: 'Unsupported client request' } }) });
        }
        if (method !== 'session/update' || !active || params.sessionId !== sid) return;
        const update = params.update;
        if (!['agent_message_chunk', 'agent_thought_chunk', 'tool_call'].includes(update.sessionUpdate)) return;
        if (!run.turn) {
          run.begin(emit);
          run.receipt(emit, active.submit);
        }
        if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
          text += update.content.text;
          if (text.length > 1048576) throw Error('oversized ACP response');
        }
        return;
      }
      if (request && id === request.id) {
        const stage = request.method;
        request = null;
        if (error || !result) throw Error('ACP startup failed');
        if (stage === 'initialize') {
          if (result.protocolVersion !== 1) throw Error('unsupported ACP version');
          const resume = config.conversation;
          return init(send, resume ? 'session/load' : 'session/new', {
            cwd: config.cwd, mcpServers: [], ...(resume ? { sessionId: resume } : {}),
          });
        }
        if (stage === 'session/set_model') return ready(emit);
        sid = result.sessionId || config.conversation;
        if (!sid || config.conversation && config.conversation !== sid) throw Error('unexpected ACP session');
        if (config.model && result.models?.currentModelId !== config.model) {
          if (!result.models?.availableModels?.some(m => m.modelId === config.model)) throw Error('unverified ACP model');
          return init(send, 'session/set_model', { sessionId: sid, modelId: config.model });
        }
        return ready(emit);
      }
      if (!active || id !== active.id) return;
      const { submit } = active;
      active = null;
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
      if (cancellation && cancelled) run.receipt(emit, cancellation);
      run.message(emit, text);
      run.end(emit, cancelled ? 'interrupted' : result?.stopReason === 'end_turn' ? 'completed' : 'failed');
      cancellation = null;
      text = '';
    },
  };
};

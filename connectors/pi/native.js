'use strict';

module.exports = function native(config) {
  const run = require('../native-stream')(config, require('./manifest'));
  if (config.roleFile) config = { ...config, provider: 'openrouter' };
  if (!config.provider || !config.model) throw Error('missing Pi profile');
  const ownTools = module.exports.ownTools(config.ownAccess);
  const personalMcp = config.ownAccess === 'full';
  const pending = new Map();
  let failed = false;
  return {
    versionString: run.versionString, capabilities: ['submit', 'steer', 'interrupt'],
    argv: [config.executable || 'pi', '--mode', 'rpc', '--provider', config.provider, '--model', config.model,
      ...(config.effort ? ['--thinking', config.effort] : []), ...(run.server || ownTools.length ? ['--tools', [...run.tools, ...ownTools, ...(personalMcp ? ['codemode'] : [])].join(',')] : ['--no-tools']),
      '--no-extensions', ...(config.role === 'reviewer' ? ['--no-mcp'] : []),
      ...(personalMcp ? ['-e', 'builtin:mcp', '-e', 'builtin:codemode', '--approve'] : []), ...(config.ownAccess === 'full' ? [] : ['--no-skills']), ...(config.sessionDir ? ['--session-dir', config.sessionDir] : []),
      ...(config.roleFile ? ['--append-system-prompt', config.roleFile] : []),
      '--session-id', run.conversation, ...(run.server ? ['-e', require.resolve('./native-extension.mjs')] : [])],
    start(send) { send({ type: 'get_state', id: 'init' }); },
    encode({ op, id, text, turn }) {
      const key = 'wc-' + id;
      pending.set(key, { id, op, turn });
      return op === 'interrupt' ? { type: 'abort', id: key } :
        { type: 'prompt', id: key, message: text, ...(op === 'steer' ? { streamingBehavior: 'steer' } : {}) };
    },
    isProviderEvent({ type, message }) {
      // response acknowledges a client RPC. User message lifecycle events
      // echo the prompt text submitted to this RPC session.
      return type !== 'response' && !(message?.role === 'user' && ['message_start', 'message_update', 'message_end'].includes(type));
    },
    receive(event, send, emit) {
      const { type, id, data, message } = event;
      if (type === 'response') {
        if (id === 'init') {
          if (!event.success || data?.sessionId !== run.conversation || data.isStreaming) throw Error('unexpected Pi session');
          if (data.model?.provider !== config.provider || data.model.id !== config.model)
            throw Object.assign(Error('unexpected Pi session model'), { code: 'NATIVE_MODEL_UNVERIFIED' });
          if (config.effort && data.thinkingLevel !== config.effort) throw Error('unexpected Pi effort');
          return run.ready(emit);
        }
        const task = pending.get(id);
        if (!task) return;
        pending.delete(id);
        if (task.op === 'steer' && !event.success) return run.receipt(emit, task.id, 'refused', task.turn);
        if (!event.success) throw Error('Pi operation unconfirmed');
        if (task.op === 'interrupt') return run.receipt(emit, task.id, 'accepted', task.turn);
        if (!['started', 'queued', 'handled'].includes(data?.disposition)) throw Error('unknown Pi disposition');
        if (task.op === 'steer') {
          if (data.disposition !== 'started') return run.receipt(emit, task.id, 'accepted', task.turn);
          // Pi has settled the reserved turn and started a new run.
          run.begin(emit);
          return run.receipt(emit, task.id);
        }
        if (task.turn && task.turn !== run.turn) throw Error('late Pi response');
        run.begin(emit);
        run.receipt(emit, task.id);
        if (data.disposition === 'handled' && task.op === 'submit') run.end(emit, 'completed');
      } else if (type === 'message_end' && message.role === 'assistant') {
        failed ||= message.stopReason === 'error';
        run.message(emit, message.content.filter(c => c.type === 'text').map(c => c.text).join(''),
          message.stopReason !== 'stop');
      } else if (type === 'agent_settled') {
        run.end(emit, event.aborted ? 'interrupted' : failed ? 'failed' : 'completed');
        failed = false;
      }
    },
  };
};

module.exports.ownTools = access => access === 'full' ? ['read', 'edit', 'write', 'grep', 'find', 'ls'] :
  access === 'read' ? ['read', 'grep', 'find', 'ls'] : [];

module.exports.scoutHelper = null;
// Pi reads the person's own tool server file itself.
module.exports.loadsOwnServers = true;

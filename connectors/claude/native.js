'use strict';

const { randomUUID } = require('node:crypto');

module.exports = function native(config) {
  const run = require('../native-stream')(config, require('./manifest'));
  const ownTools = module.exports.ownTools(config.ownAccess);
  const names = config.projectServerNames || [];
  const resources = names.length ? ['ListMcpResourcesTool', 'ReadMcpResourceTool'] : [];
  const serverFile = config.projectServers ? JSON.stringify({ mcpServers: config.projectServers }) : undefined;
  const pending = new Map();
  let interrupt, failure, accepted = false;
  return {
    serverFile,
    versionString: run.versionString, reportsText: true, capabilities: ['submit', 'steer', 'interrupt'],
    argv: ['claude', '-p', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json',
      '--replay-user-messages', '--include-partial-messages', '--tools', [...ownTools, ...resources].join(','), '--strict-mcp-config',
      ...(run.server ? ['--mcp-config', JSON.stringify({ mcpServers: { wheelchair: run.server } })] : []),
      ...(serverFile ? ['--mcp-config', '/dev/fd/3'] : []),
      ...(run.server || ownTools.length || names.length ? ['--allowedTools', [...run.tools.map(name => 'mcp__wheelchair__' + name), ...ownTools, ...resources, ...names.map(name => 'mcp__' + name.replace(/[^A-Za-z0-9_-]/g, '_') + '__*')].join(',')] : []),
      ...(config.roleFile ? ['--append-system-prompt-file', config.roleFile] : []),
      ...(config.effort ? ['--effort', config.effort] : []),
      ...(Number.isInteger(config.compaction_limit) ? ['--autocompact', String(config.compaction_limit)] : []),
      ...(config.model ? ['--model', config.model] : []), config.conversation ? '--resume' : '--session-id', run.conversation],
    start(send) { send({ type: 'control_request', request_id: 'init', request: { subtype: 'initialize' } }); },
    encode({ op, id, text, turn }) {
      const uuid = randomUUID();
      if (op === 'interrupt') {
        interrupt = { id, uuid, turn };
        return { type: 'control_request', request_id: uuid, request: { subtype: 'interrupt' } };
      }
      pending.set(uuid, id);
      return { type: 'user', message: { role: 'user', content: text }, uuid, session_id: run.conversation, parent_tool_use_id: null };
    },
    isProviderEvent(event) {
      // control_response acknowledges our control request. The echoed user
      // frame has our UUID, or is marked as replayed. Tool results can also
      // use the user envelope and still represent provider work.
      if (event.type === 'control_response') return false;
      if (event.type !== 'user' || !(pending.has(event.uuid) || event.isReplay === true)) return true;
      const content = event.message?.content;
      return Array.isArray(content) && content.some(part => part?.type === 'tool_result');
    },
    receive(event, send, emit, agentTool) {
      if (event.parent_tool_use_id != null) return;
      const { type, response } = event;
      if (event.session_id && event.session_id !== run.conversation) throw Error('unexpected Claude session');
      if (type === 'control_response') {
        if (response.subtype !== 'success') throw Error('Claude control failed');
        if (response.request_id === 'init') return run.ready(emit);
        if (interrupt && response.request_id === interrupt.uuid) {
          run.receipt(emit, interrupt.id, 'accepted', interrupt.turn);
          interrupt.confirmed = true;
        }
      }
      if (type === 'control_request') {
        send({ type: 'control_response', response: { subtype: 'error', request_id: event.request_id, error: 'Unsupported request' } });
      }
      if (event.session_id !== run.conversation) return;
      if (type === 'stream_event' && pending.size && event.event?.type === 'message_start') run.begin(emit);
      if (type === 'user' && pending.has(event.uuid)) {
        run.begin(emit);
        run.receipt(emit, pending.get(event.uuid), 'accepted', run.turn, event.uuid);
        pending.delete(event.uuid);
        accepted = true;
      }
      if (type === 'assistant' && run.turn) {
        const text = (event.message?.content || []).filter(part => part.type === 'text' && typeof part.text === 'string').map(part => part.text).join('');
        if (text) agentTool?.text?.(run.turn, text);
        // These blocks summarize text the lead wrote; the original words are not sent.
        const condensed = (event.narration_block_indexes || []).map(i => event.message?.content?.[i]?.thinking).filter(part => typeof part === 'string').join('');
        if (condensed) agentTool?.text?.(run.turn, condensed, true);
      }
      if (type === 'assistant' && (pending.size || run.turn)) {
        if (event.error === 'authentication_failed') failure = { authenticationFailed: true };
        if (event.error === 'rate_limit') failure = { limited: true };
      }
      if (type === 'result' && run.turn && accepted) {
        run.message(emit, event.result);
        run.end(emit, interrupt?.confirmed && event.is_error ? 'interrupted' :
          event.is_error || event.subtype !== 'success' ? 'failed' : 'completed', failure);
        failure = undefined;
        accepted = false;
        interrupt = null;
      }
    },
  };
};

module.exports.ownTools = access => access === 'full' ? ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Agent', 'Skill'] :
  access === 'helper' ? ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch'] :
  access === 'read' ? ['Read', 'Glob', 'Grep'] : [];

module.exports.scoutHelper = 'Agent';
module.exports.programEnv = { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' };

module.exports.personalServers = { file: '.claude.json', account: true, projects: true,
  normalize: entry => entry.type === 'streamable-http' ? { ...entry, type: 'http' } : entry };

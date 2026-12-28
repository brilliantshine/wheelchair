'use strict';

module.exports = config => {
  // ACP advertises each effort as a distinct model ID. The shared adapter
  // requires that exact ID in session/new before it can submit a prompt.
  if (config.effort) {
    const levels = require('./manifest').models.efforts;
    const { model, effort } = config;
    if (!model || !levels.includes(effort)) throw Error('unsupported Antigravity effort');
    const suffix = levels.find(level => model.endsWith('-' + level));
    if (suffix && suffix !== effort) throw Error('conflicting Antigravity effort');
    config = { ...config, model: suffix ? model : model + '-' + effort, effort: undefined };
  }
  return require('../native-acp')(config, 'agy', require('./manifest'), module.exports.ownTools(config.ownAccess), { compactAtTurnEnd: true });
};
module.exports.roleInput = require('../native-acp').roleInput;

module.exports.ownTools = access => access === 'full' ? ['read_file', 'write_file', 'edit_file', 'search_web', 'invoke_subagent'] :
  access === 'read' ? ['read_file'] : [];

module.exports.scoutHelper = 'invoke_subagent';

// Antigravity writes a remote server as serverUrl (or url) and has no SSE field.
module.exports.personalServers = { file: '.gemini/config/mcp_config.json', acp: true,
  off: entry => entry.disabled === true,
  normalize: entry => entry.command === undefined && (entry.serverUrl ?? entry.url) !== undefined
    ? { ...entry, type: entry.type ?? 'http', url: entry.serverUrl ?? entry.url } : entry };

'use strict';

module.exports = config => require('../native-acp')(config, 'kimi', require('./manifest'), module.exports.ownTools(config.ownAccess));
module.exports.roleInput = require('../native-acp').roleInput;

module.exports.ownTools = access => access === 'full' ? ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'ReadMediaFile', 'WebSearch', 'FetchURL', 'Agent', 'Skill'] :
  access === 'read' ? ['Read', 'Glob', 'Grep', 'ReadMediaFile'] : [];

module.exports.scoutHelper = 'Agent';

module.exports.personalServers = { file: 'mcp.json', homeEnv: 'KIMI_CODE_HOME', defaultHome: '.kimi-code', transportField: true, acp: true, allowSse: true };

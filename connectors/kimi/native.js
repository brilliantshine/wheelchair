'use strict';

module.exports = config => require('../native-acp')(config, 'kimi', require('./manifest'), module.exports.ownTools(config.commandAccess));
module.exports.roleInput = require('../native-acp').roleInput;

module.exports.ownTools = access => access === 'full' ? ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'ReadMediaFile', 'WebSearch', 'FetchURL'] :
  access === 'read' ? ['Read', 'Glob', 'Grep', 'ReadMediaFile'] : [];
